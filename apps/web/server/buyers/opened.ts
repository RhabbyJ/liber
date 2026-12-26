import { prisma } from "@liber/db";
import { count } from "../core/limit";

/** More different buyers than this in 24 hours is not how somebody sells a home. */
export const BUYERS_A_DAY = 200;

/** Of the buyers whose page this seller had on the screen in the last 24 hours: whether this one is among them, how many others, and since when. */
export async function openedToday(sellerId: string, buyerProfileId: string) {
  const [opened] = await prisma.$queryRaw<{ again: boolean; oldest: Date | null; others: number }[]>`
    SELECT coalesce(bool_or("buyerProfileId" = ${buyerProfileId}), false) AS again,
      (count(*) FILTER (WHERE "buyerProfileId" <> ${buyerProfileId}))::integer AS others,
      min("lastViewedAt") FILTER (WHERE "buyerProfileId" <> ${buyerProfileId}) AS oldest
    FROM public."SellerBuyerMark" WHERE "sellerId" = ${sellerId}::uuid AND "lastViewedAt" > now() - interval '24 hours'`;
  return opened!;
}

/**
 * Whether this one fits into the day. Whoever was opened today already does. The new ones are counted here as well: of many
 * at the same moment none knows of the others, because nothing about them is written down yet.
 */
export async function mayOpen(sellerId: string, buyerProfileId: string) {
  const { again, others } = await openedToday(sellerId, buyerProfileId);
  return again || (others < BUYERS_A_DAY && (await count({ max: BUYERS_A_DAY, name: "buyer-opened", per: 86_400 }, sellerId)).allowed);
}
