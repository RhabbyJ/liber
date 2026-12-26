import { Prisma } from "@liber/db";
import { LIMITS } from "@liber/validators";
import type { Tx } from "../core/db";
import { eachDue, type Job } from "../jobs/job";
import { personSelect, publicPerson } from "../people";
import { notify } from "./notify";

/** Minutes after a buyer's last change before anybody hears of it: they change one thing after the other. */
const SETTLED = 10;

/** For a query with `mark` and `person`, its seller: they still have the buyer saved, may see buyers, and could find this one. */
export const stillFollows = Prisma.sql`
  mark."savedAt" IS NOT NULL AND person.status = 'ACTIVE'
  AND ('ADMIN' = ANY (person.roles) OR EXISTS (SELECT 1 FROM app_private.active_sellers seller WHERE seller.user_id = person.id))
  AND EXISTS (SELECT 1 FROM app_private.listed_buyers listed WHERE listed.profile_id = mark."buyerProfileId" AND NOT EXISTS (
    SELECT 1 FROM public."UserBlock" block
    WHERE (block."blockerUserId", block."blockedUserId") IN ((listed.user_id, person.id), (person.id, listed.user_id))))`;

type News = { at: Date; budget: number | null; buyerProfileId: string; id: string; sellerId: string };

/**
 * Tells sellers about a buyer they saved who has changed what they look for, or looks again, since the seller last looked.
 * Once a day for each buyer, and not about what is older than three days: a clock that stood still brings no old news.
 */
const tell = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<News[]>`
  SELECT mark."sellerId"::text || ':' || mark."buyerProfileId" AS id, mark."sellerId"::text, mark."buyerProfileId", buyer."criteriaChangedAt" AS at,
    CASE WHEN mark."seenBudgetMax" <> least(buyer."budgetMax", ${LIMITS.price}) THEN buyer."budgetMax"::float8 END AS budget
  FROM public."BuyerProfile" buyer
  JOIN public."SellerBuyerMark" mark ON mark."buyerProfileId" = buyer.id
  JOIN public."User" person ON person.id = mark."sellerId"
  WHERE buyer.status = 'ACTIVE' AND buyer."criteriaChangedAt" > timezone('utc', now()) - interval '3 days'
    AND buyer."criteriaChangedAt" <= timezone('utc', now()) - make_interval(mins => ${SETTLED}::integer)
    AND buyer."criteriaChangedAt" > timezone('utc', greatest(mark."savedAt", mark."lastViewedAt"))
    AND mark."sellerId"::text || ':' || mark."buyerProfileId" <> ALL (${skip}::text[]) AND ${stillFollows}
    AND NOT EXISTS (
      SELECT 1 FROM public."Notification" said WHERE said."userId" = mark."sellerId" AND said.type = 'SAVED_CHANGED' AND said.about = mark."buyerProfileId"
        AND said."createdAt" > least(buyer."criteriaChangedAt", timezone('utc', now()) - interval '1 day'))
  ORDER BY buyer."criteriaChangedAt", mark."sellerId" LIMIT 1 FOR NO KEY UPDATE OF mark SKIP LOCKED`,
async (tx: Tx, { at, budget, buyerProfileId, sellerId }) => {
  const { user } = await tx.buyerProfile.findUniqueOrThrow({ select: { user: { select: personSelect } }, where: { id: buyerProfileId } });
  await notify(tx, "SAVED_CHANGED", sellerId, { at: at.getTime(), budget, buyer: publicPerson(user).name, buyerProfileId });
});

export const jobs: Job[] = [
  { every: 15, name: "Tell sellers about saved buyers", run: async ({ deadline }) => ({ told: await tell(deadline) }) },
];
