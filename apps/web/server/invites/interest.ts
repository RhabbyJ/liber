import type { prisma } from "@liber/db";
import { firstName } from "../../lib/person";
import { inTransaction } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { dealNames, endDeals, lockMyDeal } from "../deals/deals";
import { notify } from "../notify/notify";

/** For so long after the end. The database has the same limit. */
const DAYS = 30;

export type AfterEnd = {
  /** A later invite from the same seller for the same home. */
  again: string | null;
  /** The buyer can tell the seller that they are still interested. */
  mayAsk: boolean;
};

/**
 * What a buyer can still do about an invite that is over. They can ask once for each that ended without a yes, while the
 * seller could send it again today. Why they cannot is never said: it may be a block.
 */
export async function afterEnd(client: Pick<typeof prisma, "$queryRaw">, inviteId: string): Promise<AfterEnd> {
  const [row] = await client.$queryRaw<AfterEnd[]>`
    SELECT later.id AS again,
      later.id IS NULL AND invite."stillInterestedAt" IS NULL AND deal.end_reason IN ('DECLINED', 'EXPIRED')
        AND coalesce(invite."endedAt", invite."expiresAt") > timezone('utc', now()) - make_interval(days => ${DAYS}::integer)
        AND home.property_id IS NOT NULL
        AND app_private.invite_refusal(deal.seller_id, deal.buyer_profile_id, deal.property_id) IS NULL AS "mayAsk"
    FROM app_private.deals deal
    JOIN public."Invite" invite ON invite.id = deal.invite_id
    LEFT JOIN app_private.ready_homes home ON home.property_id = deal.property_id AND home.version = invite."propertyIdentityVersion"
    LEFT JOIN LATERAL (
      SELECT other.id FROM public."Invite" other
      WHERE other."sellerId" = deal.seller_id AND other."buyerProfileId" = deal.buyer_profile_id AND other."propertyId" = deal.property_id
        AND other."propertyIdentityVersion" = invite."propertyIdentityVersion" AND other."sentAt" > invite."sentAt"
      ORDER BY other."sentAt" DESC LIMIT 1) later ON true
    WHERE deal.invite_id = ${inviteId} AND deal.phase = 'ENDED'`;
  return row ?? { again: null, mayAsk: false };
}

/**
 * The buyer takes a no, or their silence, back. The seller hears of it once, with the way to invite them again; the invite
 * itself stays over. Asking twice is the same as asking once. Returns the seller's first name.
 */
export function sayInterested(buyerId: string, inviteId: string) {
  return inTransaction(async (tx) => {
    const { buyerProfileId, interestedAt, role, sellerId } = await lockMyDeal(tx, buyerId, { inviteId });
    if (role !== "BUYER") throw notFound();
    const names = (await dealNames(tx, [inviteId])).get(inviteId)!;
    const name = firstName({ name: names.seller });
    if (interestedAt) return name;
    const { again, mayAsk } = await afterEnd(tx, inviteId);
    if (!mayAsk) throw conflict(again ? `${name} has invited you again.` : `${name} can't invite you to this home right now. Nothing was sent.`);
    // Its time can be up for a moment before the job has written that down.
    await endDeals(tx, { actorId: null, inviteIds: [inviteId], reason: "EXPIRED" });
    await tx.invite.update({ data: { stillInterestedAt: new Date() }, select: { id: true }, where: { id: inviteId } });
    await notify(tx, "STILL_INTERESTED", sellerId, { ...names, buyerProfileId });
    return name;
  });
}
