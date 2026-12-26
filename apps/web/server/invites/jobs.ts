import { prisma } from "@liber/db";
import { endTime } from "../../lib/format";
import { dealNames, endDeals } from "../deals/deals";
import { eachDue, type Job } from "../jobs/job";
import { notify } from "../notify/notify";

/** How many hours before the end a buyer is reminded. */
const REMIND_AT = [24, 4];

/** Until this has run, an invite whose time is up already counts as ended everywhere; this tells both people. */
const expire = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ id: string }[]>`
  SELECT id FROM public."Invite"
  WHERE "endedAt" IS NULL AND "acceptedAt" IS NULL AND "expiresAt" <= timezone('utc', now()) AND id <> ALL (${skip}::text[])
  ORDER BY "expiresAt" LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED`,
(tx, { id }) => endDeals(tx, { actorId: null, inviteIds: [id], reason: "EXPIRED" }));

/**
 * Nobody can answer an invite that is on hold, so its time stands still on the last day: once the hold is over the buyer
 * still has a day, and is reminded of it. In all jobs of this kind what is due comes first and only then its deal, by its
 * key. The other way around Postgres reads every deal there is.
 */
const keepWaiting = () => prisma.$executeRaw`
  WITH ending AS MATERIALIZED (
    SELECT id FROM public."Invite" WHERE "endedAt" IS NULL AND "acceptedAt" IS NULL
      AND "expiresAt" > timezone('utc', now()) AND "expiresAt" < timezone('utc', now()) + interval '24 hours 10 minutes')
  UPDATE public."Invite" invite SET "expiresAt" = date_trunc('milliseconds', timezone('utc', now())) + interval '25 hours', "updatedAt" = timezone('utc', now())
  FROM (
    SELECT held.id FROM ending JOIN public."Invite" held ON held.id = ending.id AND held."endedAt" IS NULL AND held."acceptedAt" IS NULL
    CROSS JOIN LATERAL (SELECT 1 FROM app_private.deals WHERE invite_id = ending.id AND phase = 'WAITING' AND hold IS NOT NULL OFFSET 0) deal
    FOR NO KEY UPDATE OF held SKIP LOCKED) waiting
  WHERE invite.id = waiting.id`;

/**
 * Each reminder goes out at its mark, or as soon after it as the person can answer again, until the next mark. A late one is
 * as right as one in time, because it names the end.
 * Its key has the end in it: after a hold there is another one, and nobody has told the buyer yet.
 */
const remind = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ expiresAt: Date; hours: number; id: string }[]>`
  WITH due AS MATERIALIZED (
    SELECT invite.id, invite."expiresAt", mark.hours FROM unnest(${REMIND_AT}::integer[], ${[...REMIND_AT.slice(1), 0]}::integer[]) AS mark(hours, down_to)
    JOIN public."Invite" invite ON invite."expiresAt" > timezone('utc', now()) + make_interval(hours => mark.down_to)
      AND invite."expiresAt" <= timezone('utc', now()) + make_interval(hours => mark.hours)
    WHERE invite."endedAt" IS NULL AND invite."acceptedAt" IS NULL AND invite.id <> ALL (${skip}::text[]))
  SELECT due.id, due.hours, due."expiresAt"
  FROM due JOIN public."Invite" invite ON invite.id = due.id AND invite."endedAt" IS NULL AND invite."acceptedAt" IS NULL
  CROSS JOIN LATERAL (SELECT buyer_id FROM app_private.deals WHERE invite_id = due.id AND phase = 'WAITING' AND hold IS NULL OFFSET 0) deal
  WHERE NOT EXISTS (
    SELECT 1 FROM public."Notification" told WHERE told."userId" = deal.buyer_id AND told."eventKey" = 'INVITE_REMINDER:' || due.id || ':' || due.hours || ':' || (extract(epoch FROM due."expiresAt") * 1000)::bigint)
  ORDER BY due."expiresAt" LIMIT 1 FOR NO KEY UPDATE OF invite SKIP LOCKED`,
async (tx, { expiresAt, hours, id }) => {
  const names = (await dealNames(tx, [id])).get(id)!;
  await notify(tx, "INVITE_REMINDER", names.buyerId, { ...names, ends: expiresAt.getTime(), hours, replyBy: endTime(expiresAt) });
});

/** Expiring invites and reminding buyers before they do. */
export const jobs: Job[] = [
  { every: 5, name: "Expire invites", run: async ({ deadline }) => ({ extended: await keepWaiting(), expired: await expire(deadline) }) },
  { every: 5, name: "Remind buyers of invites", run: async ({ deadline }) => ({ reminded: await remind(deadline) }) },
];
