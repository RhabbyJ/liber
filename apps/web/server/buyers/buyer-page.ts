import { prisma } from "@liber/db";
import { rowId } from "@liber/validators";
import type { BuyerCardFacts, BuyerFacts } from "../../lib/buyer-facts";
import type { DealState } from "../../lib/deal-text";
import type { HomeFacts } from "../../lib/home-facts";
import { saidNo } from "../../lib/invite-next";
import { matchHome, worstFirst, type MatchLine, type Wishes } from "../../lib/match";
import { audit } from "../audit";
import { areasOfHomes, liesIn } from "../areas/home-areas";
import { hasRole, isApprovedSeller, seesBuyers, type SessionUser } from "../authz";
import { count } from "../core/limit";
import { dealsOf, dealState } from "../deals/deals";
import { homeName } from "../homes/facts";
import { myHomes } from "../homes/mine";
import { homeStatuses, type HomeStatus } from "../homes/status";
import { checkAhead, type CheckAhead } from "../identity/check";
import { invitesLeft, type InvitesLeft } from "../invites/limits";
import { marksOf, newsOf, type Marks } from "../search/marks";
import { buyersOpenTo } from "./access";
import { buyerFacts, buyerSelect } from "./facts";
import { betterHome } from "./fit";
import { BUYERS_A_DAY, openedToday } from "./opened";

/** One of the seller's homes, with how it compares with this buyer's wishes: what misses first, then what the home does not say. */
export type PageHome = {
  facts: Pick<HomeFacts, "baths" | "beds" | "city" | "id" | "isTest" | "lotSize" | "name" | "photos" | "price" | "squareFeet" | "type">;
  lines: MatchLine[];
  ready: boolean;
  /** Where it stands, for one that is not ready. */
  status: HomeStatus | null;
};

/** The latest invite of this seller to this buyer for one home. */
export type PageDeal = { conversationId: string; homeId: string; homeName: string; state: DealState };

export type BuyerPage = {
  /** When this was read. */
  asOf: string;
  buyer: BuyerFacts;
  /** Newest first, one for each home. */
  deals: PageDeal[];
  /** Only for admins: this person at the desk. */
  desk: string | null;
  /** Why no invite can go out now, and when the next one can. */
  noneLeft: InvitesLeft | null;
  /** The ID check that comes before their first invite, so that nobody reads the price only after they have decided. */
  idCheck: CheckAhead;
  /** The home the page starts with. */
  homeId: string | null;
  /** The ones that can invite first, the best fitting at the top. Empty for an admin who does not sell. */
  homes: PageHome[];
  /** False for somebody who paused: this seller still deals with them, but cannot invite them again. */
  listed: boolean;
  marks: Marks;
  /** An approved seller. Admins who only look get no invite. */
  selling: boolean;
} & Required<Pick<BuyerCardFacts, "updatedAt" | "was">>;

const DAY = 86_400;

/**
 * A buyer's page for this person: null when there is nothing for them (whatever the reason, see access.ts), `blocked` when
 * they blocked the buyer themselves, or `until` when they opened too many buyers. `preloads`: the page may have been asked
 * for without being shown, as the next and the previous buyer are.
 */
export async function buyerPage(viewer: SessionUser, id: string, { home, lastHome, preloads }: {
  /** From the address. */
  home?: string;
  /** The one used last, from its cookie. */
  lastHome?: string;
  preloads: boolean;
}): Promise<BuyerPage | { blocked: true } | { until: string } | null> {
  if (!rowId.safeParse(id).success) return null;
  const asOf = new Date().toISOString();
  const selling = isApprovedSeller(viewer);
  const [open, profile, marks, homes, deals, invites, idCheck] = await Promise.all([
    buyersOpenTo(viewer, [id]),
    prisma.buyerProfile.findUnique({ select: { ...buyerSelect, criteriaChangedAt: true, userId: true }, where: { id } }),
    marksOf(viewer.id, [id]),
    selling ? homesOf(viewer.id) : [],
    selling ? dealsWith(viewer.id, id) : [],
    selling ? invitesLeft(viewer.id) : null,
    selling ? checkAhead(viewer.id) : null,
  ]);
  const access = open.get(id);
  if (!access || !profile) return seesBuyers(viewer) && await blockedByMe(viewer.id, id) ? { blocked: true } : null;
  const until = selling && !hasRole(viewer, "ADMIN") ? await tooMany(viewer.id, id, preloads) : null;
  if (until) return { until };

  const buyer = buyerFacts(profile);
  const { seen, ...mine } = marks.get(id)!;
  const compared = homes.map((one) => compare(one, buyer.wishes)).sort(byFit);
  // A chat says more than an invite nobody has answered yet, and that more than a home they are still interested in.
  const unfinished = deals.find(({ state }) => state.kind === "open") ?? deals.find(({ state }) => state.kind !== "ended")
    ?? deals.find(({ state }) => state.kind === "ended" && state.interestedAt);
  return {
    asOf, buyer, deals, desk: hasRole(viewer, "ADMIN") ? `/admin/people/${profile.userId}` : null, homeId: startWith(compared, { lastUsed: lastHome, tried: triedHomes(deals), wanted: [home, unfinished?.homeId] }), homes: compared, idCheck,
    listed: access.listed, marks: mine, noneLeft: invites?.left === 0 ? invites : null, selling,
    ...newsOf({ seen, viewedAt: mine.viewedAt }, profile.criteriaChangedAt, buyer.wishes),
  };
}

/** Somebody knows whom they blocked. That the other one did it, or both, is never said. */
const blockedByMe = async (viewerId: string, buyerProfileId: string) =>
  await prisma.userBlock.findFirst({ select: { createdAt: true }, where: { blocked: { buyerProfile: { id: buyerProfileId } }, blockerUserId: viewerId } }) !== null;

/** The seller's homes with what comparing and explaining them needs. The invite page uses this, `byFit` and `dealsWith` too, so both agree. */
export async function homesOf(sellerId: string) {
  const homes = await myHomes(sellerId);
  const ids = homes.map(({ id }) => id);
  const [areas, statuses] = await Promise.all([areasOfHomes(prisma, ids), homeStatuses(sellerId, ids)]);
  return homes.map((home) => ({ areas: areas.get(home.id), home, status: statuses.get(home.id) ?? null }));
}

function compare({ areas, home, status }: Awaited<ReturnType<typeof homesOf>>[number], wishes: Wishes): PageHome {
  const { baths, beds, city, id, isTest, lotSize, name, photos, price, ready, squareFeet, type } = home;
  return {
    facts: { baths, beds, city, id, isTest, lotSize, name, photos: photos.slice(0, 1), price, squareFeet, type },
    lines: worstFirst(matchHome({ ...home, inArea: liesIn(areas, wishes.areas) }, wishes)),
    ready,
    status: ready ? null : status,
  };
}

type Compared = Pick<PageHome, "lines" | "ready">;
/** Homes that can invite first, the best fitting at the top. */
export const byFit = (a: Compared, b: Compared) => Number(b.ready) - Number(a.ready) || betterHome(a.lines, b.lines);

/** The homes one of the two said no to. An invite nobody answered says nothing about the home. */
export const triedHomes = (deals: PageDeal[]) => deals.filter(({ state }) => saidNo(state)).map(({ homeId }) => homeId);

/**
 * The home to start with. `homes` has the best fitting one first. The one used last wins as long as it is as good a
 * start: it can invite when another can, and it is not one of `tried` (see triedHomes) when there is another.
 */
export function startWith(homes: Pick<PageHome, "facts" | "ready">[], { lastUsed, tried = [], wanted }: { lastUsed?: string; tried?: string[]; wanted: (string | undefined)[] }) {
  const known = wanted.find((id) => homes.some(({ facts }) => facts.id === id));
  if (known) return known;
  const rank = ({ facts, ready }: (typeof homes)[number]) => (ready ? 2 : 0) + (tried.includes(facts.id) ? 0 : 1);
  const best = Math.max(...homes.map(rank));
  const starts = homes.filter((home) => rank(home) === best);
  return (starts.find(({ facts }) => facts.id === lastUsed) ?? starts[0])?.facts.id ?? null;
}

/** The latest invite of this seller to this buyer for each home, newest first. */
export async function dealsWith(sellerId: string, buyerProfileId: string): Promise<PageDeal[]> {
  const invites = await prisma.invite.findMany({
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    select: {
      id: true, propertyIdentityVersion: true,
      property: { select: { addressLine1: true, addressLine2: true, city: true, id: true, identityVersion: true, propertyType: true } },
    },
    take: 100,
    where: { buyerProfileId, sellerId },
  });
  const deals = new Map((await dealsOf(prisma, sellerId, { inviteIds: invites.map(({ id }) => id) })).map((deal) => [deal.inviteId, deal]));
  const latest = new Map<string, PageDeal>();
  for (const { id, property, propertyIdentityVersion } of invites) {
    const deal = deals.get(id);
    // An invite from before the address changed was for another home.
    if (!deal || latest.has(property.id) || propertyIdentityVersion !== property.identityVersion) continue;
    latest.set(property.id, { conversationId: deal.conversationId, homeId: property.id, homeName: homeName(property), state: dealState(deal) });
  }
  return [...latest.values()];
}

/**
 * Until when this seller has to wait, or null. What counts are the different buyers whose page they really had on the
 * screen. Somebody who fetches pages without showing them never gets there, so pages of buyers not opened today have a
 * limit of their own; with neighbours loaded ahead it is three for each that is shown.
 */
async function tooMany(sellerId: string, buyerProfileId: string, preloads: boolean) {
  const { again, oldest, others } = await openedToday(sellerId, buyerProfileId);
  if (again) return null;
  let until: Date | null = null;
  if (others >= BUYERS_A_DAY) {
    until = new Date(oldest!.getTime() + DAY * 1_000);
  } else {
    const { allowed, retryAfter } = await count({ max: preloads ? 3 * BUYERS_A_DAY : BUYERS_A_DAY, name: preloads ? "buyer-overlay" : "buyer-page", per: DAY }, sellerId);
    if (!allowed) until = new Date(Date.now() + retryAfter * 1_000);
  }
  if (!until) return null;
  // Worth a look by an admin, once a day.
  const { allowed: first } = await count({ max: 1, name: "buyers-a-day-noted", per: DAY }, sellerId);
  if (first) await audit(prisma, { action: "buyers.day_limit_reached", actorId: sellerId, target: { id: sellerId, type: "user" } });
  return until.toISOString();
}
