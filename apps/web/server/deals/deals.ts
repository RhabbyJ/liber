import { prisma, Prisma } from "@liber/db";
import { dealWords, type DealEnd, type DealRole, type DealState } from "../../lib/deal-text";
import { dateTime } from "../../lib/format";
import type { Tx } from "../core/db";
import { AppError, notFound } from "../core/errors";
import { featureOn } from "../features";
import { homeName } from "../homes/facts";
import { REPLACES } from "../notify/catalogue";
import { notify, queueMail } from "../notify/notify";
import { personSelect, publicPerson } from "../people";

/**
 * A deal is one invite with its conversation, tours and letters. The database decides its phase (the view
 * app_private.deals) and refuses whatever does not fit it, so these functions explain and tell people; they are not
 * the only guard. Locks are always taken in the order home, invite, conversation.
 */
export type Deal = {
  acceptedAt: Date | null;
  /** It ended because the home was sold to this buyer. */
  bought: boolean;
  buyerId: string;
  buyerProfileId: string;
  conversationId: string;
  endedAt: Date | null;
  endedById: string | null;
  endReason: EndReason | null;
  expiresAt: Date;
  /** A review of the seller, the buyer or the home pauses everything until it is over. */
  hold: "BUYER" | "HOME" | "SELLER" | null;
  /** Whether the buyer may still look at the home as it is today, see homeShown. */
  homeShown: boolean;
  homeVersion: number;
  /** The buyer said "I'm still interested" after it had ended without a yes, and has not been invited to this home again. */
  interestedAt: Date | null;
  inviteId: string;
  phase: "ENDED" | "OPEN" | "WAITING";
  propertyId: string;
  sellerId: string;
  sentAt: Date;
  /** It ended because its seller sold the home to somebody else. Only for the seller: the buyer reads that it is gone. */
  soldElsewhere: boolean;
  viewedAt: Date | null;
};
export type MyDeal = Deal & { otherId: string; role: DealRole };
type EndReason =
  | "ADMIN" | "BLOCKED" | "CLOSED_BY_BUYER" | "CLOSED_BY_SELLER" | "DECLINED" | "EXPIRED"
  | "HOME_ARCHIVED" | "HOME_CHANGED" | "UNAVAILABLE" | "WITHDRAWN";

type Reader = Pick<typeof prisma, "$queryRaw">;

/** The home went to this buyer, as its seller said when they put it away. The buyer's own word is not enough. About a row `deal` of app_private.deals. */
const boughtIt = Prisma.sql`(deal.end_reason = 'HOME_ARCHIVED' AND EXISTS (
  SELECT 1 FROM public."LoiNegotiation" letter WHERE letter."conversationId" = deal.conversation_id AND letter."saleClosedAt" IS NOT NULL AND letter."outcomeByUserId" = deal.seller_id))`;

/** The seller said that the sale to another buyer has closed, which put the home away and ended this deal in the same moment, see server/loi/outcome.ts. */
const soldElsewhere = Prisma.sql`(deal.end_reason = 'HOME_ARCHIVED' AND EXISTS (
  SELECT 1 FROM public."LoiNegotiation" letter WHERE letter."propertyId" = deal.property_id AND letter."conversationId" <> deal.conversation_id AND letter."outcomeByUserId" = deal.seller_id
    AND letter."saleClosedAt" BETWEEN invite."endedAt" - interval '1 minute' AND invite."endedAt" + interval '1 minute'))`;

/**
 * While a deal goes on its buyer sees the home, and afterwards as long as nobody took it back or put it away, or when it is
 * theirs: not once either of the two has blocked the other or the seller's account is closed. About a row `deal` of
 * app_private.deals. Its photos follow the same rule.
 */
export const homeShown = Prisma.sql`(deal.phase <> 'ENDED' OR ((${boughtIt} OR (deal.end_reason IN ('DECLINED', 'EXPIRED', 'CLOSED_BY_BUYER')
    AND EXISTS (SELECT 1 FROM public."SellerProperty" home WHERE home.id = deal.property_id AND home."archivedAt" IS NULL)))
  AND EXISTS (SELECT 1 FROM public."User" seller WHERE seller.id = deal.seller_id AND seller.status = 'ACTIVE')
  AND NOT EXISTS (SELECT 1 FROM public."UserBlock" block WHERE (block."blockerUserId", block."blockedUserId") IN ((deal.seller_id, deal.buyer_id), (deal.buyer_id, deal.seller_id)))))`;

const select = Prisma.sql`
  SELECT deal.invite_id AS "inviteId", deal.conversation_id::text AS "conversationId", deal.phase, deal.hold,
    deal.end_reason AS "endReason", deal.seller_id::text AS "sellerId", deal.buyer_id::text AS "buyerId",
    deal.buyer_profile_id AS "buyerProfileId", deal.property_id AS "propertyId", invite."propertyIdentityVersion" AS "homeVersion", ${homeShown} AS "homeShown", ${boughtIt} AS bought, ${soldElsewhere} AS "soldElsewhere",
    invite."sentAt", invite."viewedAt", invite."acceptedAt", invite."expiresAt",
    CASE WHEN invite."stillInterestedAt" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public."Invite" later
      WHERE later."sellerId" = invite."sellerId" AND later."buyerProfileId" = invite."buyerProfileId" AND later."propertyId" = invite."propertyId" AND later."sentAt" > invite."sentAt"
    ) THEN invite."stillInterestedAt" END AS "interestedAt",
    CASE WHEN deal.phase = 'ENDED' THEN coalesce(invite."endedAt", invite."expiresAt") END AS "endedAt", invite."endedByUserId"::text AS "endedById"
  FROM app_private.deals deal JOIN public."Invite" invite ON invite.id = deal.invite_id`;

function mine(deal: Deal, viewerId: string): MyDeal {
  const buying = deal.buyerId === viewerId;
  return { ...deal, otherId: buying ? deal.sellerId : deal.buyerId, role: buying ? "BUYER" : "SELLER" };
}

/** The viewer's own deals by invite or conversation. Ids of other people's deals are simply missing from the answer. */
export async function dealsOf(client: Reader, viewerId: string, ids: { conversationIds: string[] } | { inviteIds: string[] }): Promise<MyDeal[]> {
  const which = "inviteIds" in ids
    ? Prisma.sql`deal.invite_id = ANY (${ids.inviteIds}::text[])`
    : Prisma.sql`deal.conversation_id = ANY (${ids.conversationIds}::uuid[])`;
  const rows = await client.$queryRaw<Deal[]>`${select} WHERE ${which} AND ${viewerId}::uuid IN (deal.seller_id, deal.buyer_id)`;
  return rows.map((deal) => mine(deal, viewerId));
}

/** One of the viewer's own deals, or the same "not found" for a stranger's and a missing one. */
export async function findMyDeal(client: Reader, viewerId: string, id: { conversationId: string } | { inviteId: string }) {
  const [deal] = await dealsOf(client, viewerId, "inviteId" in id ? { inviteIds: [id.inviteId] } : { conversationIds: [id.conversationId] });
  if (!deal) throw notFound();
  return deal;
}

/** Holds these invites and their conversations still until the transaction ends, in the order in which app_private.end_invites takes them. */
export async function lockDeals(tx: Tx, inviteIds: string[]) {
  await tx.$queryRaw`
    SELECT 1 FROM public."Invite" invite JOIN public."Conversation" conversation ON conversation."inviteId" = invite.id
    WHERE invite.id = ANY (${inviteIds}::text[]) ORDER BY invite.id FOR NO KEY UPDATE OF invite, conversation`;
}

/** Holds one of the viewer's own deals still, then reads it as it is now. */
export async function lockMyDeal(tx: Tx, viewerId: string, id: { conversationId: string } | { inviteId: string }) {
  const { inviteId } = await findMyDeal(tx, viewerId, id);
  await lockDeals(tx, [inviteId]);
  return findMyDeal(tx, viewerId, { inviteId });
}

/** For admins, who are not part of the deal. */
export async function findDeals(client: Reader, inviteIds: string[]) {
  return client.$queryRaw<Deal[]>`${select} WHERE deal.invite_id = ANY (${inviteIds}::text[])`;
}

/** What the viewer may know about where the deal stands. The only thing about its state that leaves the server. */
export function dealState(deal: MyDeal): DealState {
  if (deal.phase === "WAITING" && !deal.hold) return { kind: "waiting", replyBy: deal.expiresAt.toISOString() };
  if (deal.phase === "ENDED") {
    const at = (deal.endedAt ?? deal.expiresAt).toISOString();
    return { at, kind: "ended", reason: endFor(deal), ...(deal.interestedAt && { interestedAt: deal.interestedAt.toISOString() }) };
  }
  if (!deal.hold) return { kind: "open" };
  // A buyer is on hold because an admin has hidden their profile. A suspended account ends its deals.
  const about = { BUYER: "profile", HOME: "home", SELLER: "account" } as const;
  const cause = deal.role === (deal.hold === "HOME" ? "SELLER" : deal.hold) ? about[deal.hold] : undefined;
  return cause ? { cause, kind: "hold" } : { kind: "hold" };
}

/** To the other person a block reads like any ending: "declined" or "withdrawn" before a reply, "ended" after it. */
function endFor({ acceptedAt, bought, endedById, endReason, otherId, role, soldElsewhere }: MyDeal): DealEnd {
  const buying = role === "BUYER";
  switch (endReason) {
    case "DECLINED": return buying ? "DECLINED_BY_YOU" : "DECLINED";
    case "EXPIRED": return "EXPIRED";
    case "WITHDRAWN": return buying ? "WITHDRAWN" : "WITHDRAWN_BY_YOU";
    case "CLOSED_BY_BUYER": return buying ? "ENDED_BY_YOU" : "ENDED_BY_OTHER";
    case "CLOSED_BY_SELLER": return buying ? "ENDED_BY_OTHER" : "ENDED_BY_YOU";
    case "HOME_CHANGED": return buying ? "HOME_GONE" : "HOME_CHANGED_BY_YOU";
    case "HOME_ARCHIVED": return bought ? "SOLD" : buying ? "HOME_GONE" : soldElsewhere ? "HOME_SOLD_BY_YOU" : "HOME_ARCHIVED_BY_YOU";
    case "BLOCKED":
      if (endedById && endedById !== otherId) return "BLOCKED_BY_YOU";
      return acceptedAt ? "ENDED_BY_OTHER" : buying ? "WITHDRAWN" : "DECLINED";
    // Whoever closes their account ends it themselves. An admin who does it is neither of the two.
    default: return endedById === otherId ? "LEFT" : "ENDED";
  }
}

/** The names a notification or a list needs, in as few queries as there are kinds of things. */
export async function dealNames(tx: Pick<Tx, "invite">, inviteIds: string[]) {
  const invites = await tx.invite.findMany({
    select: {
      buyerProfile: { select: { user: { select: personSelect } } },
      conversation: { select: { id: true } },
      id: true,
      property: { select: { addressLine1: true, addressLine2: true, city: true, id: true, propertyType: true } },
      seller: { select: personSelect },
    },
    where: { id: { in: inviteIds } },
  });
  return new Map(invites.map(({ buyerProfile, conversation, id, property, seller }) => [id, {
    buyer: publicPerson(buyerProfile.user).name,
    buyerId: buyerProfile.user.id,
    conversationId: conversation!.id,
    home: homeName(property),
    inviteId: id,
    propertyId: property.id,
    seller: publicPerson(seller).name,
    sellerId: seller.id,
  }]));
}

/**
 * The buyer's first reply accepts the invite. Call it with a locked deal, before adding the reply. `tell: false` is for
 * a reply that the seller hears of anyway, such as times for a tour: one thing happened, so there is one notice.
 */
export async function acceptDeal(tx: Tx, deal: MyDeal, { tell = true } = {}) {
  if (deal.phase === "OPEN") return;
  if (deal.phase !== "WAITING" || deal.role !== "BUYER" || deal.hold) throw closedError(deal);
  const now = new Date();
  await tx.invite.update({ data: { acceptedAt: now, viewedAt: deal.viewedAt ?? now }, select: { id: true }, where: { id: deal.inviteId } });
  await addSystemLine(tx, deal.conversationId, "INVITE_ACCEPTED", deal.buyerId);
  if (!tell) return;
  const names = (await dealNames(tx, [deal.inviteId])).get(deal.inviteId)!;
  await notify(tx, "INVITE_ACCEPTED", deal.sellerId, names);
}

/** What happened, as a line in the chat. The page words it for whoever reads it; `body` is only a fallback. Returns its number. */
export async function addSystemLine(
  tx: Tx, conversationId: string, event: Prisma.MessageUncheckedCreateInput["event"], actorId: string | null, refId?: string,
) {
  const { seq } = await tx.message.create({
    data: { actorUserId: actorId, body: "Update", clientMessageId: crypto.randomUUID(), conversationId, event, kind: "SYSTEM", refId },
    select: { seq: true },
  });
  return seq;
}

/** Refuses unless both people can write, tour and negotiate right now. */
export function requireOpen(deal: MyDeal) {
  if (deal.phase !== "OPEN" || deal.hold) throw closedError(deal);
}

/** Why nothing can be added, in the reader's words. The screen reloads the deal when it sees this code. */
export function closedError(deal: MyDeal) {
  return new AppError("DEAL_CLOSED", dealWords(dealState(deal), deal.role).sentence, { status: 409 });
}

/**
 * Ends these deals for one reason, with their tours and letters, and tells whoever did not do it. Deals that are
 * already over are left as they are. Returns the ids it ended. When a home or a person changes, call this first:
 * the database would end the deals by itself, but nobody would be told.
 */
export async function endDeals(tx: Tx, { actorId, inviteIds, reason }: { actorId: string | null; inviteIds: string[]; reason: EndReason }) {
  if (!inviteIds.length) return [];
  const letters = await tx.loiNegotiation.findMany({ select: { inviteId: true }, where: { inviteId: { in: inviteIds }, status: { in: ["AWAITING_BUYER_RESPONSE", "AWAITING_SELLER_RESPONSE", "TERMS_ALIGNED"] } } });
  const withLetter = new Set(letters.map(({ inviteId }) => inviteId));
  const over = await tx.$queryRaw<{ id: string; tourAt: Date | null; tourId: string | null }[]>`
    SELECT invite_id AS id, tour_id::text AS "tourId", tour_starts_at AS "tourAt"
    FROM app_private.end_invites(${inviteIds}::text[], ${reason}::public."InviteEndReason", ${actorId}::uuid)`;
  const ended = over.map(({ id }) => id);
  const tours = new Map(over.map(({ id, tourAt, tourId }) => [id, tourAt && tourId ? { at: tourAt, id: tourId } : null]));
  // One after the other: a transaction has one connection.
  const names = await dealNames(tx, ended);
  for (const deal of await findDeals(tx, ended)) {
    await tellEnded(tx, deal, names.get(deal.inviteId)!, actorId, { letter: withLetter.has(deal.inviteId) && featureOn("LOI", deal.buyerId, deal.sellerId), tour: tours.get(deal.inviteId) });
  }
  return ended;
}

type Names = { buyer: string; conversationId: string; home: string; inviteId: string; seller: string };

/**
 * That it is over and, when they had agreed on a tour, that nobody has to go there. Whoever has terms open or agreed
 * (`letter`) gets a mail about the end itself, unless the one about the tour says it.
 */
async function tellEnded(tx: Tx, deal: Deal, names: Names, actorId: string | null, { letter, tour }: { letter: boolean; tour?: { at: Date; id: string } | null }) {
  for (const viewerId of [deal.buyerId, deal.sellerId]) {
    if (viewerId === actorId) {
      // What the bell still asks them to answer is over by their own hand.
      await tx.notification.deleteMany({ where: { about: names.conversationId, readAt: null, type: { in: [...REPLACES.DEAL_ENDED!] }, userId: viewerId } });
      continue;
    }
    const viewer = mine(deal, viewerId);
    const state = dealState(viewer);
    // Whoever bought the home has just been told that the sale has closed.
    if (state.kind !== "ended" || state.reason === "SOLD") continue;
    const who = viewer.role === "BUYER" ? names.seller : names.buyer;
    if (state.reason === "DECLINED") await notify(tx, "INVITE_DECLINED", viewerId, names);
    else if (state.reason === "WITHDRAWN") await notify(tx, "INVITE_WITHDRAWN", viewerId, names);
    else if (state.reason === "EXPIRED") await notify(tx, viewer.role === "BUYER" ? "INVITE_MISSED" : "INVITE_EXPIRED", viewerId, names);
    else {
      const type = state.reason === "HOME_GONE" ? "HOME_GONE" : "DEAL_ENDED";
      if (type === "HOME_GONE") await notify(tx, type, viewerId, names);
      else await notify(tx, type, viewerId, { ...names, left: state.reason === "LEFT", who: state.reason === "ENDED_BY_OTHER" || state.reason === "LEFT" ? who : null });
      const { conversationId, inviteId } = names;
      if (letter && !tour) await queueMail(tx, { eventKey: `${type}:${inviteId}`, href: `/messages/${conversationId}`, kind: "LETTER_OVER", subjectId: inviteId, userId: viewerId });
    }
    if (tour) await notify(tx, "TOUR_CANCELLED", viewerId, { conversationId: names.conversationId, home: names.home, tourId: tour.id, when: dateTime(tour.at), who: null });
  }
}

/** How many invites run out unless this buyer answers them, for a SELECT that may also read other things. */
export const waitingInviteCount = (buyerId: string) => Prisma.sql`(
  SELECT count(*)::integer FROM app_private.deals WHERE buyer_id = ${buyerId}::uuid AND phase = 'WAITING' AND hold IS NULL)`;

/** The deals that a change to a home, an account or a pair of people ends. */
export async function unfinishedDeals(client: Reader, of: { buyerProfileId: string } | { pair: [string, string] } | { propertyId: string } | { sellerId: string }) {
  const which = "propertyId" in of ? Prisma.sql`deal.property_id = ${of.propertyId}`
    : "sellerId" in of ? Prisma.sql`deal.seller_id = ${of.sellerId}::uuid`
      : "buyerProfileId" in of ? Prisma.sql`deal.buyer_profile_id = ${of.buyerProfileId}`
        : Prisma.sql`deal.seller_id = ANY (${of.pair}::uuid[]) AND deal.buyer_id = ANY (${of.pair}::uuid[])`;
  const rows = await client.$queryRaw<{ id: string }[]>`SELECT deal.invite_id AS id FROM app_private.deals deal WHERE ${which} AND deal.phase <> 'ENDED'`;
  return rows.map(({ id }) => id);
}

/** Ends everything between two people and keeps them apart, in both directions, until it is undone. The other person is never told of a block. */
export async function blockPerson(tx: Tx, { blockedId, blockerId }: { blockedId: string; blockerId: string }) {
  await tx.$queryRaw`SELECT app_private.lock_pair(${blockerId}::uuid, ${blockedId}::uuid) IS NULL AS done`;
  await endDeals(tx, { actorId: blockerId, inviteIds: await unfinishedDeals(tx, { pair: [blockerId, blockedId] }), reason: "BLOCKED" });
  await tx.userBlock.upsert({
    create: { blockedUserId: blockedId, blockerUserId: blockerId },
    select: { createdAt: true },
    update: {},
    where: { blockerUserId_blockedUserId: { blockedUserId: blockedId, blockerUserId: blockerId } },
  });
}

/** Lets them find each other again. What the block ended stays ended. */
export async function unblockPerson(tx: Tx, { blockedId, blockerId }: { blockedId: string; blockerId: string }) {
  await tx.userBlock.deleteMany({ where: { blockedUserId: blockedId, blockerUserId: blockerId } });
}
