import { prisma, Prisma } from "@liber/db";
import { seesBuyers, type SessionUser } from "../authz";
import { notBlocked } from "../blocks/blocks";

/** `listed`: sellers can find and invite them now. Somebody who paused can still be read by a seller they are dealing with. */
type OpenBuyer = { listed: boolean };

/**
 * Which of these buyers this person may open. The others are just missing from the answer: paused, suspended, hidden by
 * a review, a block in either direction and an id that never existed must all look the same to whoever asks.
 */
export async function buyersOpenTo(viewer: SessionUser, buyerProfileIds: string[]) {
  return seesBuyers(viewer) ? openBuyers(viewer.id, buyerProfileIds) : new Map<string, OpenBuyer>();
}

/** The same for a caller that has already checked that this is an approved seller or an admin. */
export async function openBuyers(viewerId: string, buyerProfileIds: string[]): Promise<Map<string, OpenBuyer>> {
  if (!buyerProfileIds.length) return new Map();
  const rows = await prisma.$queryRaw<{ id: string; listed: boolean }[]>`
    SELECT buyer.profile_id AS id, listed.profile_id IS NOT NULL AS listed
    FROM app_private.active_buyers buyer
    LEFT JOIN app_private.listed_buyers listed ON listed.profile_id = buyer.profile_id
    WHERE buyer.profile_id = ANY (${buyerProfileIds}::text[]) AND buyer.user_id <> ${viewerId}::uuid
      AND ${notBlocked(Prisma.sql`buyer.user_id`, Prisma.sql`${viewerId}::uuid`)}
      AND (listed.profile_id IS NOT NULL OR EXISTS (
        SELECT 1 FROM app_private.deals deal
        WHERE deal.buyer_profile_id = buyer.profile_id AND deal.seller_id = ${viewerId}::uuid AND deal.phase <> 'ENDED'))`;
  return new Map(rows.map(({ id, listed }) => [id, { listed }]));
}
