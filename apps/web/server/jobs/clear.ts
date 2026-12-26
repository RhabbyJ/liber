import { prisma } from "@liber/db";
import { repeat } from "./job";

const BATCH = 1_000;

/** Removes what nobody needs any more and no other area looks after. In small steps, so that nothing waits for it. */
export async function clearOld(deadline: number) {
  return {
    notifications: await repeat(deadline, BATCH, oldNotifications),
    emails: await repeat(deadline, BATCH, oldMail),
    "job records": await repeat(deadline, BATCH, oldRuns),
    "rate limits": await repeat(deadline, BATCH, async () => {
      const [{ removed }] = await prisma.$queryRaw<{ removed: number }[]>`SELECT app_private.prune_rate_limit_buckets(now(), ${BATCH}::integer)::integer AS removed`;
      return removed;
    }),
  };
}

/** Half a year old. Asked person by person, because that is how they are indexed. */
const oldNotifications = () => prisma.$executeRaw`
  DELETE FROM public."Notification" WHERE id IN (
    SELECT old.id FROM public."User" person CROSS JOIN LATERAL (
      SELECT id FROM public."Notification" WHERE "userId" = person.id AND "createdAt" < timezone('utc', now()) - interval '180 days'
      ORDER BY "createdAt" LIMIT ${BATCH}::integer
    ) old LIMIT ${BATCH}::integer)`;

/** Kept for longer than a buyer who stays away has time to answer: only whoever got that mail is paused (server/buyer/jobs.ts). */
const oldMail = () => prisma.$executeRaw`
  DELETE FROM public."EmailOutbox" WHERE id IN (
    SELECT id FROM public."EmailOutbox" WHERE "createdAt" < timezone('utc', now()) - interval '60 days' AND status IN ('SENT', 'FAILED', 'CANCELLED')
    ORDER BY "createdAt" LIMIT ${BATCH}::integer FOR UPDATE SKIP LOCKED)`;

/** Runs that did nothing are only kept for a day, except each job's last one, which says that it runs. */
const oldRuns = () => prisma.$executeRaw`
  DELETE FROM public."JobRun" WHERE id IN (
    SELECT run.id FROM public."JobRun" run
    WHERE run."startedAt" < now() - interval '30 days' OR (
      run.ok AND run.result IS NULL AND run."startedAt" < now() - interval '1 day'
      AND EXISTS (SELECT 1 FROM public."JobRun" later WHERE later.job = run.job AND later."startedAt" > run."startedAt"))
    LIMIT ${BATCH}::integer)`;
