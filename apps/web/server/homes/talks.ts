import { prisma } from "@liber/db";
import { letterCounts } from "../loi/letters";

/** What is going on about a home. */
export type HomeTalks = {
  /** Open chats about it. */
  conversationIds: string[];
  /** Invites without an answer. */
  invites: number;
  /** Letters of intent that came in for it and are not over. */
  letters: number;
  /** How many of them nobody can answer at the moment. */
  onHold: number;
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

/** By home, for everything this seller has going on. A home nobody talks about is not in it. */
export async function homeTalks(sellerId: string): Promise<Map<string, HomeTalks>> {
  const [deals, { byHome }] = await Promise.all([
    prisma.$queryRaw<{ conversationIds: string[]; homeId: string; invites: number }[]>`
      SELECT deal.property_id AS "homeId", (count(*) FILTER (WHERE deal.phase = 'WAITING'))::integer AS invites,
        coalesce(array_agg(deal.conversation_id::text) FILTER (WHERE deal.phase = 'OPEN'), '{}') AS "conversationIds"
      FROM app_private.deals deal WHERE deal.seller_id = ${sellerId}::uuid AND deal.phase IN ('WAITING', 'OPEN') GROUP BY 1`,
    letterCounts(sellerId),
  ]);
  return new Map(deals.map(({ homeId, ...deal }) => {
    const letters = byHome.get(homeId);
    return [homeId, { ...deal, letters: letters?.open ?? 0, onHold: letters?.onHold ?? 0, yourTurn: letters?.yourTurn ?? 0 }];
  }));
}
