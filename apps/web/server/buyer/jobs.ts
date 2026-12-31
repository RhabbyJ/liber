import { Prisma } from "@liber/db";
import { allProblems, type BuyerAnswers } from "../../lib/buyer-profile";
import { date, listOf } from "../../lib/format";
import { eachDue, type Job } from "../jobs/job";
import { notify } from "../notify/notify";
import { mailSender } from "../notify/sender";
import { answersOf, ownProfileSelect } from "./profile";

/** Days without a visit until buyers are asked whether they still look, and as many again until sellers no longer find them. */
const AWAY = 30;
/** Days until they are asked once more when the mail did not go out. */
const AGAIN = 7;

/** Accounts for showing the site have an address that cannot exist. Nobody ever visits or reads with them. */
const REAL = Prisma.sql`buyer.status = 'ACTIVE' AND buyer.email !~* '@example\\.(com|net|org)$'`;
/** The last visit, as sellers see it too. */
const SEEN = Prisma.sql`greatest(profile."lastRefreshedAt", buyer."lastActiveAt")`;
const daysAgo = (days: number) => Prisma.sql`timezone('utc', now()) - make_interval(days => ${days}::integer)`;
const ABSENT = Prisma.sql`
  FROM public."BuyerProfile" profile JOIN public."User" buyer ON buyer.id = profile."userId" AND ${REAL}
  WHERE profile.status = 'ACTIVE' AND profile."hiddenAt" IS NULL AND ${SEEN} < ${daysAgo(AWAY)}`;
/** That they were asked, in this absence and not in an earlier one, with the mail: whoever is away looks at no bell. */
const ASKED = Prisma.sql`
  SELECT 1 FROM public."Notification" told JOIN public."EmailOutbox" mail ON mail."idempotencyKey" = told."userId" || ':' || told."eventKey"
  WHERE told."userId" = profile."userId" AND told.type = 'PROFILE_AWAY' AND told."createdAt" > ${SEEN}`;

type Absent = { id: string; seen: Date; userId: string };

/**
 * Once in each absence, with the day on which they are paused if they do not come back. A mail that did not go out has asked
 * nobody. While LiberDoor cannot send any, nobody is asked, and so nobody is paused.
 */
export const askAbsent = (deadline: number) => mailSender().kind === "MISSING" ? Promise.resolve(0) : eachDue(deadline, (tx, skip) => tx.$queryRaw<Absent[]>`
  SELECT profile.id, profile."userId"::text AS "userId", ${SEEN} AS seen ${ABSENT} AND profile.id <> ALL (${skip}::text[])
    AND NOT EXISTS (${ASKED} AND (mail.status = 'SENT' OR told."createdAt" > ${daysAgo(AGAIN)}))
  ORDER BY seen LIMIT 1 FOR NO KEY UPDATE OF profile SKIP LOCKED`,
(tx, { id, seen, userId }) => notify(tx, "PROFILE_AWAY", userId, { profileId: id, seen: date(seen), until: date(new Date(Date.now() + AWAY * 86_400_000)) }));

/** Nobody whom the mail did not reach, and not before the day it named is over. */
export const pauseAbsent = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<Absent[]>`
  UPDATE public."BuyerProfile" gone SET status = 'PAUSED', "pausedAt" = timezone('utc', now()), "updatedAt" = timezone('utc', now())
  FROM (
    SELECT profile.id, ${SEEN} AS seen ${ABSENT} AND profile.id <> ALL (${skip}::text[])
      AND EXISTS (${ASKED} AND mail.status = 'SENT' AND told."createdAt" <= ${daysAgo(AWAY + 1)})
    ORDER BY seen LIMIT 1 FOR NO KEY UPDATE OF profile SKIP LOCKED
  ) due
  WHERE gone.id = due.id
  RETURNING gone.id, gone."userId"::text AS "userId", due.seen`,
(tx, { id, seen, userId }) => notify(tx, "PROFILE_PAUSED", userId, { profileId: id, seen: date(seen) }));

/** What a profile cannot be published without. */
const NEEDED: Partial<Record<keyof BuyerAnswers, string>> = { areas: "a place", budgetMax: "your highest price", homeTypes: "the kind of home" };

/** Once ever, a day after the last answer of somebody who began a profile and has not published it. */
export const remindUnfinished = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ id: string; userId: string }[]>`
  SELECT profile.id, profile."userId"::text AS "userId"
  FROM public."BuyerProfile" profile JOIN public."User" buyer ON buyer.id = profile."userId" AND ${REAL}
  WHERE profile.status = 'DRAFT' AND profile."publishedAt" IS NULL AND profile."hiddenAt" IS NULL AND profile."createdAt" > timezone('utc', now()) - interval '30 days'
    AND profile."lastRefreshedAt" BETWEEN timezone('utc', now()) - interval '7 days' AND timezone('utc', now()) - interval '1 day'
    AND NOT EXISTS (SELECT 1 FROM public."Notification" told WHERE told."userId" = profile."userId" AND told."eventKey" = 'PROFILE_UNFINISHED:' || profile.id)
    AND profile.id <> ALL (${skip}::text[])
  ORDER BY profile."lastRefreshedAt" LIMIT 1 FOR NO KEY UPDATE OF profile SKIP LOCKED`,
async (tx, { id, userId }) => {
  const problems = allProblems(answersOf(await tx.buyerProfile.findUniqueOrThrow({ select: ownProfileSelect, where: { id } })));
  const missing = listOf((Object.keys(problems) as (keyof BuyerAnswers)[]).flatMap((field) => NEEDED[field] ?? []));
  await notify(tx, "PROFILE_UNFINISHED", userId, { missing, profileId: id });
});

export const jobs: Job[] = [
  { every: 60, name: "Pause buyers who are away", run: async ({ deadline }) => ({ asked: await askAbsent(deadline), paused: await pauseAbsent(deadline) }) },
  { every: 60, name: "Remind buyers to publish", run: async ({ deadline }) => ({ reminded: await remindUnfinished(deadline) }) },
];
