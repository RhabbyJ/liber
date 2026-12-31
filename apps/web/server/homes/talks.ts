import { prisma, Prisma } from "@liber/db";
import type { Agreement, Asking } from "../../lib/property-steps";
import { firstName } from "../../lib/person";
import { featureOn } from "../features";
import { letterCounts } from "../loi/letters";
import { personSelect, publicPerson } from "../people";

/** What is going on about a home. */
export type HomeTalks = {
  /** The buyers the seller has agreed on terms with. */
  agreed: Agreement[];
  /** Chats in which a buyer waits for the seller: for a tour time, or for the answer to a question. */
  asks: Asking[];
  /** Open chats about it. */
  conversationIds: string[];
  /** How many of the chats and invites are on hold. */
  held: { chats: number; invites: number };
  /** Invites without an answer. */
  invites: number;
  /** Letters of intent that came in for it and are not over. */
  letters: number;
  /** How many of them nobody can answer at the moment. */
  onHold: number;
  /** When the time of the first of those is over. A hold does not stop it. */
  runsOut: string | null;
  /** How many of them wait for the seller's answer. */
  yourTurn: number;
};

/** What became of the invites to a home, by buyer. Also when nothing is open about it any more, unlike its talks. */
export type InviteResults = { invited: number; opened: number; replied: number };

/** A no is not told apart from no answer, so a block never shows as a difference. Invites to a former address do not count. */
export async function inviteResults(sellerId: string, homeId: string): Promise<InviteResults> {
  const [results] = await prisma.$queryRaw<[InviteResults]>`
    SELECT count(DISTINCT invite."buyerProfileId")::integer AS invited, (count(DISTINCT invite."buyerProfileId") FILTER (WHERE invite."viewedAt" IS NOT NULL))::integer AS opened,
      (count(DISTINCT invite."buyerProfileId") FILTER (WHERE invite."acceptedAt" IS NOT NULL))::integer AS replied
    FROM public."Invite" invite JOIN public."SellerProperty" home ON home.id = invite."propertyId" AND home."identityVersion" = invite."propertyIdentityVersion"
    WHERE home.id = ${homeId} AND home."ownerUserId" = ${sellerId}::uuid`;
  return results;
}

/** Times a buyer suggested that are still to come, in this chat of the seller's. */
const asksForTour = Prisma.sql`EXISTS (
  SELECT 1 FROM public."Tour" tour WHERE tour."conversationId" = deal.conversation_id AND tour.status = 'PROPOSED' AND tour."proposedByUserId" = deal.buyer_id
    AND EXISTS (SELECT 1 FROM unnest(tour.slots) slot WHERE slot > now()))`;
/** The last word is a question of the buyer's. Read or not, it waits. */
const asksSomething = Prisma.sql`EXISTS (
  SELECT 1 FROM (SELECT * FROM public."Message" line WHERE line."conversationId" = deal.conversation_id ORDER BY line.seq DESC LIMIT 1) newest
  WHERE newest."senderUserId" = deal.buyer_id AND newest."moderationStatus" <> 'REDACTED' AND newest.body LIKE '%?%')`;

/** In how many chats a buyer waits for this seller, with the letters they can answer: the number beside "Homes". */
export const sellerTurnCount = (sellerId: string) => Prisma.sql`(
  SELECT count(*)::integer FROM app_private.deals deal
  WHERE deal.seller_id = ${sellerId}::uuid AND deal.phase = 'OPEN' AND deal.hold IS NULL AND (${asksForTour} OR ${asksSomething}
    OR EXISTS (
      SELECT 1 FROM public."LoiNegotiation" letter JOIN public."LoiRevision" version ON version.id = letter."currentRevisionId" AND version."responseDeadline" > timezone('utc', now())
      WHERE letter."conversationId" = deal.conversation_id AND letter.status = 'AWAITING_SELLER_RESPONSE' AND ${featureOn("LOI", sellerId)}::boolean)))`;

/** By home, for everything this seller has going on. A home nobody talks about is not in it. */
export async function homeTalks(sellerId: string): Promise<Map<string, HomeTalks>> {
  const [deals, { byHome }] = await Promise.all([
    prisma.$queryRaw<{ asks: { buyerId: string; id: string; tour: boolean }[]; conversationIds: string[]; held: HomeTalks["held"]; homeId: string; invites: number }[]>`
      SELECT deal.property_id AS "homeId", (count(*) FILTER (WHERE deal.phase = 'WAITING'))::integer AS invites,
        coalesce(array_agg(deal.conversation_id::text) FILTER (WHERE deal.phase = 'OPEN'), '{}') AS "conversationIds",
        jsonb_build_object('chats', count(*) FILTER (WHERE deal.phase = 'OPEN' AND deal.hold IS NOT NULL), 'invites', count(*) FILTER (WHERE deal.phase = 'WAITING' AND deal.hold IS NOT NULL)) AS held,
        coalesce(jsonb_agg(jsonb_build_object('buyerId', deal.buyer_id, 'id', deal.conversation_id, 'tour', asks.tour)) FILTER (WHERE asks.tour OR asks.something), '[]') AS asks
      FROM app_private.deals deal
      CROSS JOIN LATERAL (
        SELECT open.now AND ${asksForTour} AS tour, open.now AND ${asksSomething} AS something FROM (SELECT deal.phase = 'OPEN' AND deal.hold IS NULL AS now) open) asks
      WHERE deal.seller_id = ${sellerId}::uuid AND deal.phase IN ('WAITING', 'OPEN') GROUP BY 1`,
    letterCounts(sellerId),
  ]);
  const agreed = [...byHome.values()].flatMap((letters) => letters.agreed);
  const buyers = agreed.length ? await prisma.loiNegotiation.findMany({ select: { buyer: { select: personSelect }, id: true }, where: { id: { in: agreed.map(({ id }) => id) } } }) : [];
  const nameOf = new Map(buyers.map(({ buyer, id }) => [id, firstName(publicPerson(buyer))]));
  const asking = deals.flatMap(({ asks }) => asks.map(({ buyerId }) => buyerId));
  const askers = new Map((asking.length ? await prisma.user.findMany({ select: personSelect, where: { id: { in: asking } } }) : []).map((buyer) => [buyer.id, firstName(publicPerson(buyer))]));
  return new Map(deals.map(({ homeId, ...deal }) => {
    const letters = byHome.get(homeId);
    const asks = deal.asks.map(({ buyerId, id, tour }) => ({ href: `/messages/${id}`, name: askers.get(buyerId)!, tour }));
    return [homeId, { ...deal, asks, agreed: (letters?.agreed ?? []).map(({ id, state }) => ({ href: `/negotiations/${id}`, name: nameOf.get(id)!, state })), letters: letters?.open ?? 0, onHold: letters?.onHold ?? 0, runsOut: letters?.runsOut ?? null, yourTurn: letters?.yourTurn ?? 0 }];
  }));
}
