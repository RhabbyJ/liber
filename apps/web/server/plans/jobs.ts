import { PLANS, type PaidPlan } from "@liber/validators";
import { date } from "../../lib/format";
import { eachDue, type Job } from "../jobs/job";
import { notify } from "../notify/notify";
import { isLive } from "../payments/stripe";

/** The last day of everything somebody has paid for is near. Nothing is ever charged by itself, so they have to hear of it. */
const remind = (deadline: number) => eachDue<{ endsAt: Date; id: string; plan: PaidPlan; userId: string }>(deadline, (tx, skip) => tx.$queryRaw`
  SELECT pass.id, pass.plan, pass."endsAt", pass."userId"::text FROM public."SellerPass" pass
  JOIN public."User" seller ON seller.id = pass."userId" AND seller.status = 'ACTIVE'
  WHERE pass."refundedAt" IS NULL AND pass."isLive" = ${isLive()} AND pass."startsAt" <= timezone('utc', now()) AND pass.id <> ALL (${skip}::text[])
    AND pass."endsAt" > timezone('utc', now()) AND pass."endsAt" <= timezone('utc', now()) + interval '7 days'
    AND NOT EXISTS (SELECT 1 FROM public."SellerPass" later WHERE later."userId" = pass."userId" AND later."refundedAt" IS NULL AND later."isLive" = pass."isLive" AND later."endsAt" > pass."endsAt")
    AND NOT EXISTS (SELECT 1 FROM public."Notification" told WHERE told."userId" = pass."userId" AND told."eventKey" = 'PASS_ENDING:' || pass.id)
  ORDER BY pass."endsAt" LIMIT 1 FOR NO KEY UPDATE OF pass SKIP LOCKED`,
(tx, { endsAt, id, plan, userId }) => notify(tx, "PASS_ENDING", userId, { passId: id, plan: PLANS[plan].name, until: date(endsAt) }));

export const jobs: Job[] = [{ every: 60, name: "Remind sellers of passes", run: async ({ deadline }) => ({ reminded: await remind(deadline) }) }];
