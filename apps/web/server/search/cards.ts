import { prisma } from "@liber/db";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import type { DealState } from "../../lib/deal-text";
import { matchHome, type HomeToMatch, type MatchKey } from "../../lib/match";
import { liesIn } from "../areas/home-areas";
import { openBuyers } from "../buyers/access";
import { buyerFacts, buyerSelect } from "../buyers/facts";
import { dealsOf, dealState } from "../deals/deals";
import { homeName } from "../homes/facts";
import { NEW_FOR_MS } from "./demand-query";
import { homesInSearch } from "./homes";
import { marksOf, newsOf } from "./marks";

/** What cards compare a buyer's wishes with. `areas` and `near` only for a real home: where it lies, and close to what. `leftOut`: what somebody does not want compared. */
type ComparedHome = { areas?: Set<string>; facts: Omit<HomeToMatch, "inArea">; leftOut?: MatchKey[]; near?: Set<string> };
/** Which of a buyer's places a card names first: the lowest, and among equals the order the buyer gave. */
export type PlaceRank = (area: { id: string; slug: string }) => number;
export const inOrder = <T extends { id: string; slug: string }>(areas: T[], rank: PlaceRank) => [...areas].sort((one, other) => rank(one) - rank(other));

/** Cards of these buyers for this seller, in the given order. Buyers the seller may no longer see are left out. */
export async function buyerCards(sellerId: string, buyerProfileIds: string[], { homeId }: { homeId?: string } = {}): Promise<BuyerCardFacts[]> {
  const ids = [...new Set(buyerProfileIds)];
  const [open, homes] = await Promise.all([openBuyers(sellerId, ids), homeId ? homesInSearch(sellerId, [homeId]) : []]);
  return cardsOf(sellerId, ids.filter((id) => open.has(id)), homes[0] ?? null);
}

/** The same for a search, which has just decided who this seller may see. */
export async function cardsOf(sellerId: string, buyerProfileIds: string[], home: ComparedHome | null, rank: PlaceRank = () => 0): Promise<BuyerCardFacts[]> {
  if (!buyerProfileIds.length) return [];
  const [profiles, marks, invited] = await Promise.all([
    prisma.buyerProfile.findMany({ select: { ...buyerSelect, criteriaChangedAt: true, publishedAt: true }, where: { id: { in: buyerProfileIds } } }),
    marksOf(sellerId, buyerProfileIds),
    invitesTo(sellerId, buyerProfileIds),
  ]);
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  return buyerProfileIds.flatMap((id) => {
    const profile = byId.get(id);
    if (!profile) return [];
    const { wishes, ...buyer } = buyerFacts(profile);
    const mark = marks.get(id)!;
    const { changedAt, note, saved, viewedAt } = mark;
    return [{
      ...buyer,
      changedAt,
      invited: invited.get(id) ?? [],
      isNew: !viewedAt && Date.now() - (profile.publishedAt?.getTime() ?? 0) < NEW_FOR_MS,
      match: home ? matchHome({ ...home.facts, inArea: home.areas && liesIn(home.areas, wishes.areas), nearArea: liesIn(home.near, wishes.areas) }, wishes).filter(({ key }) => !home.leftOut?.includes(key)) : null,
      note, saved, viewedAt, ...newsOf(mark, profile.criteriaChangedAt, wishes), wishes: { ...wishes, areas: inOrder(wishes.areas, rank) },
    }];
  });
}

/** What says more comes first. Of what has ended only a no counts, and a buyer who took it back. */
const ORDER = ["open", "interested", "hold", "waiting", "ended"] as const;
const rankOf = (state: DealState) => ORDER.indexOf(state.kind === "ended" && state.interestedAt ? "interested" : state.kind);

/**
 * What this seller has going on with them, each kind the newest first. For every home only the latest invite counts, and
 * none from before its address was another one.
 */
async function invitesTo(sellerId: string, buyerProfileIds: string[]) {
  const latest = await prisma.invite.findMany({
    distinct: ["buyerProfileId", "propertyId"],
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    select: {
      buyerProfileId: true, id: true, propertyIdentityVersion: true,
      property: { select: { addressLine1: true, addressLine2: true, city: true, id: true, identityVersion: true, propertyType: true } },
    },
    where: { buyerProfileId: { in: buyerProfileIds }, property: { archivedAt: null }, sellerId },
  });
  const invites = latest.filter(({ property, propertyIdentityVersion }) => property.identityVersion === propertyIdentityVersion);
  const deals = invites.length ? await dealsOf(prisma, sellerId, { inviteIds: invites.map(({ id }) => id) }) : [];
  const byInvite = new Map(deals.map((deal) => [deal.inviteId, deal]));
  const invited = new Map<string, BuyerCardFacts["invited"]>();
  for (const { buyerProfileId, id, property } of invites) {
    const deal = byInvite.get(id);
    const state = deal && dealState(deal);
    if (!state || (state.kind === "ended" && state.reason !== "DECLINED" && !state.interestedAt)) continue;
    const card = { homeId: property.id, homeName: homeName(property), href: `/messages/${deal.conversationId}`, state };
    invited.set(buyerProfileId, [...invited.get(buyerProfileId) ?? [], card].sort((a, b) => rankOf(a.state) - rankOf(b.state)));
  }
  return invited;
}
