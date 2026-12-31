import { prisma } from "@liber/db";
import { NO_OWN_COSTS, readTerms, type LoiRole } from "@liber/validators";
import { glanceAt, type Glance } from "../../components/loi/glance";
import { sumsNow, sumsOf } from "../../components/loi/sums";
import type { LetterState } from "../../components/loi/types";
import type { BuyerBadge } from "../../lib/buyer-facts";
import type { HomeFacts } from "../../lib/home-facts";
import { firstName, type Person } from "../../lib/person";
import { dealsOf } from "../deals/deals";
import { homeSelect } from "../homes/facts";
import { homeFor } from "../invites/home";
import { personSelect, publicPerson } from "../people";
import { badgesFor, unprovenIn } from "./evidence";
import { isPast, newestOf, pausesAmong, wordsFor, type LetterLine } from "./letters";
import { moneyOf, ownCostsOf } from "./own-costs";
import { listedFor, stateOf, stateSelect } from "./state";

/** One exchange in a list, by its newest version. Only what this person may know: their own sums, nobody else's. */
export type ListedLetter = Pick<LetterLine, "deadline" | "href" | "id" | "label" | "price" | "tone" | "turn"> & {
  /** What LiberDoor has checked about the buyer. For the seller who has to choose. */
  badges: BuyerBadge[];
  /** What has to stand beside `cash`, or it would mislead. */
  beside: string[];
  /** In dollars: what a buyer has to bring, or what a seller keeps before paying off a loan. */
  cash: number | null;
  /** Whether every cost in it is known. */
  complete: boolean;
  glance: Glance;
  home: HomeFacts;
  other: Person;
  /** When a letter on hold ends: its time runs on, although nobody can answer it. */
  runsOut: string | null;
  /** When the first letter of the exchange was begun: an order that stays while people answer. */
  since: string;
  state: LetterState;
  /** What a seller should not take for granted, see unprovenIn(). */
  unproven: string | null;
};
export type LetterList = {
  /** It holds only the letters for one home, and there are others. */
  filtered: boolean;
  /** Still going on. The ones waiting for this person come first. */
  open: ListedLetter[];
  past: ListedLetter[];
  /** How many finished ones there are, of which `past` holds the newest. */
  pastTotal: number;
  side: LoiRole;
  /** The sides this person has letters on. Somebody can sell one home and buy another. */
  sides: LoiRole[];
  /** How many wait for this person's answer, on each side. */
  turns: Record<LoiRole, number>;
};

/**
 * Somebody's letters on one side, each exchange once. Without `side` it is the one where something happened last. `homeId`
 * leaves only what a seller received for this home, as long as there is something.
 */
export async function myLetters(viewerId: string, { homeId, past: pastCount = 10, side: wanted }: { homeId?: string; past?: number; side?: LoiRole } = {}): Promise<LetterList> {
  const rows = await prisma.loiNegotiation.findMany({
    orderBy: { attempt: "asc" },
    select: { ...stateSelect, buyerUserId: true, conversationId: true, createdAt: true, id: true, propertyId: true, sellerUserId: true, updatedAt: true },
    where: listedFor(viewerId),
  });
  const now = new Date();
  const since = new Map(rows.map(({ conversationId, createdAt }) => [conversationId, createdAt] as const).reverse());
  const stands = newestOf(rows).map((row) => {
    const role: LoiRole = row.buyerUserId === viewerId ? "BUYER" : "SELLER";
    return { ...row, role, since: since.get(row.conversationId)!, state: stateOf(row, role, now) };
  });
  const pauses = await pausesAmong(stands.map(({ conversationId }) => conversationId));
  const newest = stands.map((row) => {
    const pause = pauses.get(row.conversationId);
    return { ...row, isPast: isPast(row.state, pause), words: wordsFor(row.state, pause) };
  }).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const sides = (["BUYER", "SELLER"] as const).filter((role) => newest.some((row) => row.role === role));
  const about = newest.filter(({ propertyId, role }) => role === "SELLER" && propertyId === homeId);
  const side = about.length ? "SELLER" : sides.find((role) => role === wanted) ?? newest[0]?.role ?? wanted ?? "BUYER";

  const all = newest.filter(({ role }) => role === side);
  const mine = about.length ? about : all;
  const until = ({ currentRevision, state, words }: (typeof mine)[number]) => (state === "mine" && words.turn ? currentRevision!.responseDeadline.getTime() : Infinity);
  const open = mine.filter((row) => !row.isPast).sort((a, b) => until(a) - until(b) || 0);
  const past = mine.filter((row) => row.isPast);
  const shown = [...open, ...past.slice(0, pastCount)];
  const listed = await listedLetters(viewerId, side, shown);
  const turnsAs = (as: LoiRole) => newest.filter(({ role, state, words }) => role === as && state === "mine" && words.turn).length;
  return {
    filtered: mine.length < all.length, open: listed.slice(0, open.length), past: listed.slice(open.length), pastTotal: past.length, side, sides,
    turns: { BUYER: turnsAs("BUYER"), SELLER: turnsAs("SELLER") },
  };
}

type Row = { conversationId: string; id: string; propertyId: string; since: Date; state: LetterState; words: ReturnType<typeof wordsFor> };

async function listedLetters(viewerId: string, role: LoiRole, rows: Row[]): Promise<ListedLetter[]> {
  if (!rows.length) return [];
  const [deals, letters, noted] = await Promise.all([
    dealsOf(prisma, viewerId, { conversationIds: rows.map(({ conversationId }) => conversationId) }),
    prisma.loiNegotiation.findMany({
      select: {
        buyer: { select: { ...personSelect, buyerProfile: { select: { badges: { orderBy: { badgeType: "asc" }, select: { badgeType: true, coversBudget: true, expiresAt: true, isTest: true }, where: { status: "ACTIVE" } } } } } },
        currentRevision: { select: { computedSummary: true, responseDeadline: true, terms: true } }, drafts: { select: { terms: true }, where: { ownerUserId: viewerId } }, id: true,
        property: { select: homeSelect }, propertyIdentityVersion: true, propertySnapshot: true, seller: { select: personSelect },
      },
      where: { id: { in: rows.map(({ id }) => id) } },
    }),
    ownCostsOf(viewerId, rows.map(({ propertyId }) => propertyId)),
  ]);
  const dealOf = new Map(deals.map((deal) => [deal.conversationId, deal]));
  const letterOf = new Map(letters.map((letter) => [letter.id, letter]));
  return rows.flatMap(({ conversationId, id, propertyId, since, state, words }) => {
    const { buyer, currentRevision, drafts, property, propertyIdentityVersion, propertySnapshot, seller } = letterOf.get(id)!;
    const deal = dealOf.get(conversationId);
    const written = currentRevision ?? drafts[0];
    if (!deal || !written) return [];
    const terms = readTerms(written.terms);
    const other = publicPerson(role === "BUYER" ? seller : buyer);
    const [name, own] = [firstName(other), noted.get(propertyId) ?? null];
    const sums = currentRevision ? sumsOf(role, moneyOf(role, { stored: currentRevision.computedSummary, terms }, own), terms, name) : sumsNow(role, terms, name, own ?? NO_OWN_COSTS);
    const badges = role === "SELLER" ? badgesFor(terms, buyer.buyerProfile?.badges ?? []) : [];
    const end = currentRevision ? currentRevision.responseDeadline.toISOString() : null;
    return [{
      ...words,
      badges,
      beside: sums?.beside ?? [],
      cash: sums?.total == null ? null : sums.total / 100,
      complete: sums?.complete ?? false,
      deadline: words.turn ? end : null,
      glance: glanceAt(terms, role),
      home: homeFor(role, property, { shown: deal.homeShown, snapshot: propertySnapshot, version: propertyIdentityVersion }),
      href: `/negotiations/${id}`,
      id,
      other,
      price: terms.price ? terms.price / 100 : null,
      runsOut: !words.turn && (state === "mine" || state === "theirs") ? end : null,
      since: since.toISOString(),
      state,
      unproven: role === "SELLER" ? unprovenIn(state, terms, badges) : null,
    }];
  });
}
