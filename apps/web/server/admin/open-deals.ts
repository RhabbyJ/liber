import { prisma } from "@liber/db";
import { DEAL_ENDINGS, reasonText } from "@liber/validators";
import type { DealCount } from "../../lib/admin-text";
import { dealWords } from "../../lib/deal-text";
import { audit } from "../audit";
import { inTransaction } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { dealState, endDeals, findDeals, type Deal } from "../deals/deals";
import { homeName } from "../homes/facts";
import { personSelect } from "../people";
import { decidedAlready } from "./decided";
import { accountPerson, type AccountPerson } from "./names";

/** What is still open: an invite waits for a first reply, a chat is what comes after it. */
export const countDeals = (deals: Pick<Deal, "phase">[]): DealCount => ({
  chats: deals.filter(({ phase }) => phase === "OPEN").length, invites: deals.filter(({ phase }) => phase === "WAITING").length,
});

/** Something that is going on between somebody and `other`. Admins see that it is there, never what was written. */
export type OpenDeal = {
  home: string;
  /** Of the invite, which a chat keeps. */
  id: string;
  other: AccountPerson;
  sentAt: string;
  /** Whether the other one is the buyer. */
  toBuyer: boolean;
  what: "chat" | "invite";
  words: { label: string; tone: "good" | "wait" };
};

/** The newest of these invites, as the account sees them that they belong to. */
export async function openDeals(userId: string, inviteIds: string[], limit: number): Promise<OpenDeal[]> {
  const invites = await prisma.invite.findMany({
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    select: {
      buyerProfile: { select: { user: { select: personSelect } } }, id: true, property: { select: { addressLine1: true, addressLine2: true, city: true, propertyType: true } },
      seller: { select: personSelect }, sentAt: true,
    },
    take: limit, where: { id: { in: inviteIds } },
  });
  const deals = await findDeals(prisma, invites.map(({ id }) => id));
  return invites.flatMap(({ buyerProfile: { user: buyer }, id, property, seller, sentAt }) => {
    const deal = deals.find(({ inviteId }) => inviteId === id);
    if (!deal || deal.phase === "ENDED") return [];
    const { label, tone } = dealWords(dealState({ ...deal, otherId: deal.buyerId, role: "SELLER" }), "SELLER");
    const toBuyer = seller.id === userId;
    return [{
      home: homeName(property), id, other: accountPerson(toBuyer ? buyer : seller), sentAt: sentAt.toISOString(), toBuyer, what: deal.phase === "OPEN" ? "chat" : "invite",
      words: { label, tone: tone === "good" ? tone : "wait" },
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
