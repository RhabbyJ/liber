import { prisma } from "@liber/db";
import { BADGES, BUYER_DOCUMENTS, labelOf, type Badge } from "@liber/validators";
import { date } from "../../lib/format";
import { eachDue, type Job } from "../jobs/job";
import { notify } from "../notify/notify";
import { badgeHref } from "./badges";
import { removeOldPapers } from "./old-papers";
import { clearTestApprovals } from "./test-homes";

/** How many days before the end a buyer is reminded. */
const REMIND_AT = [14, 3];
/** Which paper is for which badge. */
const PAPERS = BUYER_DOCUMENTS.map(({ badge, value }) => `${badge}:${value}`);

type Row = { badge: Badge; expiresAt: Date; id: string; isTest: boolean; userId: string };

/** A badge stops counting the minute it expires, whether or not this has run. This writes it down and tells the buyer. */
export const endExpiredBadges = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<Row[]>`
  UPDATE public."BuyerBadge" badge SET status = 'EXPIRED', "endedAt" = timezone('utc', now()), "updatedAt" = timezone('utc', now())
  FROM (
    SELECT due.id, profile."userId" FROM public."BuyerBadge" due JOIN public."BuyerProfile" profile ON profile.id = due."buyerProfileId"
    WHERE due.status = 'ACTIVE' AND due."expiresAt" <= timezone('utc', now()) AND due.id <> ALL (${skip}::text[])
    ORDER BY due."expiresAt" LIMIT 1 FOR NO KEY UPDATE OF due SKIP LOCKED
  ) due
  WHERE badge.id = due.id
  RETURNING badge.id, badge."badgeType"::text AS badge, badge."expiresAt", badge."isTest", due."userId"::text AS "userId"`,
async (tx, { badge, expiresAt, id, isTest, userId }) => {
  if (isTest) return;
  await notify(tx, "BADGE_ENDED", userId, {
    badge: labelOf(BADGES, badge), badgeId: id, href: badgeHref(badge), reason: `It counted until ${date(expiresAt)}. Renew it to get it back.`,
  });
});

/** Within the day after each mark; later "14 days" would not be true any more. Nobody is reminded who has sent a new paper already. */
export const remindOfBadges = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<(Omit<Row, "isTest"> & { days: number })[]>`
  SELECT badge.id, badge."badgeType"::text AS badge, badge."expiresAt", profile."userId"::text AS "userId", mark.days
  FROM public."BuyerBadge" badge
  JOIN unnest(${REMIND_AT}::integer[]) AS mark(days) ON badge."expiresAt" <= timezone('utc', now()) + make_interval(days => mark.days)
    AND badge."expiresAt" > timezone('utc', now()) + make_interval(days => mark.days - 1)
  JOIN public."BuyerProfile" profile ON profile.id = badge."buyerProfileId"
  JOIN public."User" buyer ON buyer.id = profile."userId" AND buyer.status = 'ACTIVE'
  WHERE badge.status = 'ACTIVE' AND NOT badge."isTest" AND badge.id <> ALL (${skip}::text[])
    AND NOT EXISTS (
      SELECT 1 FROM public."VerificationDocument" paper
      WHERE paper."buyerProfileId" = badge."buyerProfileId" AND paper."reviewStatus" = 'PENDING' AND badge."badgeType" || ':' || paper."documentType" = ANY (${PAPERS}::text[]))
    AND NOT EXISTS (
      SELECT 1 FROM public."Notification" told WHERE told."userId" = profile."userId" AND told."eventKey" = 'BADGE_EXPIRING:' || badge.id || ':' || mark.days)
  ORDER BY badge."expiresAt" LIMIT 1 FOR NO KEY UPDATE OF badge SKIP LOCKED`,
(tx, { badge, days, expiresAt, id, userId }) => notify(tx, "BADGE_EXPIRING", userId, { badge: labelOf(BADGES, badge), badgeId: id, days, href: badgeHref(badge), until: date(expiresAt) }));

/**
 * A seller is somebody who has asked, also when the sign-up broke off before their request was written down. Until they have
 * confirmed their address nobody knows whether they exist.
 */
export const addRequests = () => prisma.$executeRaw`
  INSERT INTO public."SellerAccess" (id, "userId", "updatedAt")
  SELECT gen_random_uuid()::text, seller.id, timezone('utc', now()) FROM public."User" seller
  WHERE 'SELLER' = ANY (seller.roles) AND NOT EXISTS (SELECT 1 FROM public."SellerAccess" access WHERE access."userId" = seller.id)
    AND EXISTS (SELECT 1 FROM auth.users account WHERE account.id = seller.id AND account.email_confirmed_at IS NOT NULL)
  ON CONFLICT ("userId") DO NOTHING`;

export const jobs: Job[] = [
  { every: 5, name: "End badges", run: async ({ deadline }) => ({ ended: await endExpiredBadges(deadline) }) },
  { every: 60, name: "Remind buyers of badges", run: async ({ deadline }) => ({ reminded: await remindOfBadges(deadline) }) },
  { every: 5, name: "Add missing seller requests", run: async () => ({ added: await addRequests() }) },
  { every: 60, name: "Delete old papers", run: async ({ deadline }) => ({ deleted: await removeOldPapers(deadline) }) },
  { every: 1, name: "Clear test approvals", run: () => clearTestApprovals() },
];
