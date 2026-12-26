import { prisma, type Prisma } from "@liber/db";
import type { BuyerCardFacts, BuyerFacts } from "../../lib/buyer-facts";
import type { Person } from "../../lib/person";
import { personSelect, publicPerson } from "../people";
import { buyerCards } from "../search/cards";
import type { Marks } from "../search/marks";
import { openBuyers } from "./access";
import { buyerFacts, buyerSelect } from "./facts";
import { betterFit } from "./fit";

/**
 * Somebody on a list who is not looking now. Why is never said: a pause, a review and a block look the same. `open`:
 * something is still open with them, so their page opens.
 */
export type GoneBuyer = Pick<Marks, "changedAt" | "note"> & { id: string; open: boolean; person: Person };

/** The first cards, everybody's id in the same order, and apart from them whoever is not looking right now. */
export type BuyerList = { cards: BuyerCardFacts[]; gone: GoneBuyer[]; ids: string[] };
/** `homeId`: the seller's home they are compared with. `through`: buyers the cards have to reach down to, the ones chosen for a comparison. */
type Part = { homeId?: string; most: number; through?: string[] };

/** The cards of the first `most` in this order. */
async function firstOf(viewerId: string, ids: string[], { homeId, most, through = [] }: Part) {
  const reach = ids.reduce((far, id, at) => (through.includes(id) ? Math.max(far, at + 1) : far), most);
  return { cards: await buyerCards(viewerId, ids.slice(0, reach), { homeId }), ids };
}

/**
 * The buyers this person saved: the last one first, the highest budget first, or whom the home fits best. Expects an
 * approved seller or an admin, like openBuyers().
 */
export async function savedBuyers(viewerId: string, { sort, ...part }: Part & { sort?: "budget" | "fit" }): Promise<BuyerList> {
  const { gone, here } = await marked(viewerId, { newest: { savedAt: "desc" }, where: { savedAt: { not: null } } });
  if (sort === "budget") here.sort((a, b) => b.budget - a.budget);
  let ids = here.map(({ id }) => id);
  if (sort === "fit" && part.homeId) {
    const all = await buyerCards(viewerId, ids, { homeId: part.homeId });
    ids = all.sort((a, b) => betterFit(a.match ?? [], b.match ?? [])).map(({ id }) => id);
  }
  return { gone, ...await firstOf(viewerId, ids, part) };
}

/** What somebody wants to find again is not older, and not further down than this. */
const VIEWED_DAYS = 30;
const MOST_VIEWED = 300;

/** The buyers this seller opened lately, and at any time when they wrote a note, the last one first, without the ones they hid. `full`: there were more. */
export async function viewedBuyers(sellerId: string, part: Part): Promise<BuyerList & { full: boolean }> {
  const since = new Date(Date.now() - VIEWED_DAYS * 86_400_000);
  const { gone, here } = await marked(sellerId, { most: MOST_VIEWED, newest: { lastViewedAt: "desc" }, where: { hiddenAt: null, OR: [{ lastViewedAt: { gt: since } }, { lastViewedAt: { not: null }, note: { not: null } }] } });
  return { full: here.length + gone.length === MOST_VIEWED, gone, ...await firstOf(sellerId, here.map(({ id }) => id), part) };
}

export type HiddenBuyer = BuyerFacts & Pick<Marks, "changedAt" | "note">;
/** The buyers this person took out of their results, hidden last first, with the note that says why. */
export async function hiddenBuyers(viewerId: string, most: number): Promise<{ buyers: HiddenBuyer[]; gone: GoneBuyer[]; ids: string[] }> {
  const { gone, here } = await marked(viewerId, { newest: { hiddenAt: "desc" }, where: { hiddenAt: { not: null } } });
  const shown = here.slice(0, most);
  const profiles = new Map((shown.length ? await prisma.buyerProfile.findMany({ select: buyerSelect, where: { id: { in: shown.map(({ id }) => id) } } }) : []).map((profile) => [profile.id, profile]));
  return { buyers: shown.flatMap(({ changedAt, id, note }) => { const profile = profiles.get(id); return profile ? [{ ...buyerFacts(profile), changedAt, note }] : []; }), gone, ids: here.map(({ id }) => id) };
}

/** Whoever of these is looking now, side by side. Why somebody is missing is not said. */
export async function comparedBuyers(viewerId: string, ids: string[], homeId?: string): Promise<BuyerCardFacts[]> {
  const open = await openBuyers(viewerId, ids);
  return buyerCards(viewerId, ids.filter((id) => open.get(id)?.listed), { homeId });
}

/** Everybody with these marks: `here` can be found now, `gone` cannot. */
async function marked(viewerId: string, { most, newest, where }: { most?: number; newest: Prisma.SellerBuyerMarkOrderByWithRelationInput; where: Prisma.SellerBuyerMarkWhereInput }) {
  const rows = await prisma.sellerBuyerMark.findMany({
    orderBy: [newest, { buyerProfileId: "asc" }],
    select: { buyerProfile: { select: { budgetMax: true, user: { select: personSelect } } }, buyerProfileId: true, note: true, updatedAt: true },
    where: {
      ...where,
      // People they blocked themselves stand on the list of blocked people, and only there.
      buyerProfile: { user: { userBlocksReceived: { none: { blockerUserId: viewerId } } } },
      sellerId: viewerId,
    },
    take: most,
  });
  const open = await openBuyers(viewerId, rows.map(({ buyerProfileId }) => buyerProfileId));
  return {
    gone: rows.filter(({ buyerProfileId }) => !open.get(buyerProfileId)?.listed)
      .map(({ buyerProfile, buyerProfileId, note, updatedAt }) => ({ changedAt: updatedAt.toISOString(), id: buyerProfileId, note, open: open.has(buyerProfileId), person: publicPerson(buyerProfile.user) })),
    here: rows.filter(({ buyerProfileId }) => open.get(buyerProfileId)?.listed)
      .map(({ buyerProfile, buyerProfileId, note, updatedAt }) => ({ budget: Number(buyerProfile.budgetMax ?? 0), changedAt: updatedAt.toISOString(), id: buyerProfileId, note })),
  };
}
