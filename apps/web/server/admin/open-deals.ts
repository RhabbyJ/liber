import { prisma } from "@liber/db";
import { DEAL_ENDINGS, reasonText } from "@liber/validators";
import type { DealCount } from "../../lib/admin-text";
import { dealWords } from "../../lib/deal-text";
import { weekday } from "../../lib/format";
import { audit } from "../audit";
import { inTransaction } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { dealState, endDeals, findDeals, type Deal } from "../deals/deals";
import { homeName } from "../homes/facts";
import { wordsFor } from "../loi/letters";
import { stateOf, stateSelect } from "../loi/state";
import { personSelect } from "../people";
import { decidedAlready } from "./decided";
import { accountPerson, type AccountPerson } from "./names";

/** What is still open: an invite waits for a first reply, a chat is what comes after it. */
export const countDeals = (deals: Pick<Deal, "phase">[]): DealCount => ({
  chats: deals.filter(({ phase }) => phase === "OPEN").length, invites: deals.filter(({ phase }) => phase === "WAITING").length,
});

/** Something that is going on between somebody and `other`. Admins see how far it has come, never what was written. */
export type OpenDeal = {
  /** It ended because the home was sold to this buyer: nothing is left to end. */
  bought: boolean;
  home: string;
  /** Of the invite, which a chat keeps. */
  id: string;
  other: AccountPerson;
  sentAt: string;
  /** Whether the other one is the buyer. */
  toBuyer: boolean;
  what: "chat" | "invite";
  words: Step;
};
type Step = { label: string; tone?: "good" | "wait" };

const OVER = { declined: "Letter declined", expired: "Letter expired", stopped: "Letter ended", withdrawn: "Letter withdrawn" };

/** How far these chats have come beyond talking: a tour, then the letter, then what became of it. A letter that was not submitted is its buyer's own business. */
async function stepsOf(inviteIds: string[], now = new Date()): Promise<Map<string, Step>> {
  const [tours, letters] = await Promise.all([
    prisma.tour.findMany({
      orderBy: { createdAt: "asc" }, select: { conversation: { select: { inviteId: true } }, startsAt: true, status: true },
      where: { conversation: { inviteId: { in: inviteIds } }, status: { in: ["CONFIRMED", "DONE", "PROPOSED"] } },
    }),
    prisma.loiNegotiation.findMany({ orderBy: { attempt: "asc" }, select: { ...stateSelect, inviteId: true }, where: { currentSequence: { gt: 0 }, inviteId: { in: inviteIds } } }),
  ]);
  const steps = new Map<string, Step>();
  for (const { conversation: { inviteId }, startsAt, status } of tours) {
    if (status !== "PROPOSED") steps.set(inviteId, startsAt! > now ? { label: `Tour on ${weekday(startsAt!)}`, tone: "good" } : { label: "Toured the home", tone: "good" });
    else if (!steps.has(inviteId)) steps.set(inviteId, { label: "Tour suggested", tone: "wait" });
  }
  for (const { inviteId, ...letter } of letters) {
    const state = stateOf(letter, "SELLER", now);
    if (state === "mine" || state === "theirs") steps.set(inviteId, { label: `Letter waits for the ${state === "mine" ? "seller" : "buyer"}`, tone: "wait" });
    else if (state in OVER) steps.set(inviteId, { label: OVER[state as keyof typeof OVER] });
    else {
      const { label, tone } = wordsFor(state, undefined);
      steps.set(inviteId, { label, tone: tone === "good" ? tone : undefined });
    }
  }
  return steps;
}

/** The newest of these invites, as the account sees them that they belong to. Over are only those that a home was sold with. */
export async function openDeals(userId: string, inviteIds: string[], limit: number): Promise<OpenDeal[]> {
  const invites = await prisma.invite.findMany({
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    select: {
      buyerProfile: { select: { user: { select: personSelect } } }, id: true, property: { select: { addressLine1: true, addressLine2: true, city: true, propertyType: true } },
      seller: { select: personSelect }, sentAt: true,
    },
    take: limit, where: { id: { in: inviteIds } },
  });
  const ids = invites.map(({ id }) => id);
  const [deals, steps] = await Promise.all([findDeals(prisma, ids), stepsOf(ids)]);
  return invites.flatMap(({ buyerProfile: { user: buyer }, id, property, seller, sentAt }) => {
    const deal = deals.find(({ inviteId }) => inviteId === id);
    if (!deal || (deal.phase === "ENDED" && !deal.bought)) return [];
    const state = dealState({ ...deal, otherId: deal.buyerId, role: "SELLER" });
    const { label, tone } = dealWords(state, "SELLER");
    const toBuyer = seller.id === userId;
    return [{
      bought: deal.phase === "ENDED", home: homeName(property), id, other: accountPerson(toBuyer ? buyer : seller), sentAt: sentAt.toISOString(), toBuyer,
      what: deal.phase === "WAITING" ? "invite" : "chat", words: (state.kind === "open" && steps.get(id)) || { label, tone: tone === "wait" ? tone : "good" },
    }];
  });
}

/** Ends one of them for good, with its tours and its letter. Both people hear that it has ended, and neither hears why. */
export async function endDeal(actorId: string, { inviteId, note, reason }: { inviteId: string; note?: string; reason: string }) {
  return inTransaction(async (tx) => {
    const [deal] = await findDeals(tx, [inviteId]);
    if (!deal) throw notFound();
    // Nothing comes back when it ended in the meantime.
    const ended = deal.phase === "ENDED" ? [] : await endDeals(tx, { actorId, inviteIds: [inviteId], reason: "ADMIN" });
    const { acceptedAt, endedBy, endReason, property } = await tx.invite.findUniqueOrThrow({
      select: { acceptedAt: true, endedBy: { select: personSelect }, endReason: true, property: { select: { addressLine1: true, addressLine2: true, city: true, propertyType: true } } },
      where: { id: inviteId },
    });
    const [home, what] = [homeName(property), acceptedAt ? "chat" : "invite"];
    if (ended.length) {
      await audit(tx, { action: "deal.ended", actorId, details: { address: home, reason: reasonText(DEAL_ENDINGS, reason, note), what }, target: { id: inviteId, type: "invite" } });
    } else if (endReason !== "ADMIN") {
      throw conflict("This has ended already.");
    } else if (endedBy?.id !== actorId) {
      throw decidedAlready("ended this", endedBy, actorId);
    }
    return { home, what };
  });
}
