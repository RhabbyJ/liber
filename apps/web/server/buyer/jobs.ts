import { Prisma } from "@liber/db";
import { MAX_AREAS } from "@liber/validators";
import { COUNTY } from "../../lib/areas";
import { allProblems, type BuyerAnswers } from "../../lib/buyer-profile";
import { date, listOf } from "../../lib/format";
import { needsCheck } from "../identity/check";
import { eachDue, type Job } from "../jobs/job";
import { notify } from "../notify/notify";
import { mailSender } from "../notify/sender";
import { viewsOf } from "../search/marks";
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
  const answers = (Object.keys(problems) as (keyof BuyerAnswers)[]).flatMap((field) => NEEDED[field] ?? []);
  const missing = listOf([...answers, ...(await needsCheck(tx, userId) ? ["your ID check"] : [])]);
  await notify(tx, "PROFILE_UNFINISHED", userId, { missing, profileId: id });
});

/** So many days without an invite are a reason to say what helps. */
const QUIET = 14;

/** Once ever, two weeks after sellers could find somebody whom none of them has invited: how many have looked, and what is most likely to help. */
export const cheerQuiet = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ badges: number; id: string; userId: string }[]>`
  SELECT profile.id, profile."userId"::text AS "userId", (SELECT count(*)::integer FROM public."BuyerBadge" badge WHERE badge."buyerProfileId" = profile.id AND badge.status = 'ACTIVE') AS badges
  FROM public."BuyerProfile" profile JOIN public."User" buyer ON buyer.id = profile."userId" AND ${REAL}
  WHERE profile.status = 'ACTIVE' AND profile."hiddenAt" IS NULL AND profile."publishedAt" BETWEEN ${daysAgo(4 * QUIET)} AND ${daysAgo(QUIET)}
    AND NOT EXISTS (SELECT 1 FROM public."Invite" invite WHERE invite."buyerProfileId" = profile.id AND (invite."sentAt" > ${daysAgo(QUIET)} OR invite."endedAt" IS NULL))
    AND NOT EXISTS (SELECT 1 FROM public."Notification" told WHERE told."userId" = profile."userId" AND told."eventKey" = 'PROFILE_QUIET:' || profile.id)
    AND profile.id <> ALL (${skip}::text[])
  ORDER BY profile."publishedAt" LIMIT 1 FOR NO KEY UPDATE OF profile SKIP LOCKED`,
async (tx, { badges, id, userId }) => {
  const { areas } = answersOf(await tx.buyerProfile.findUniqueOrThrow({ select: ownProfileSelect, where: { id } }));
  const hasRoom = areas.length < MAX_AREAS && !areas.some(({ slug }) => slug === COUNTY);
  const tip = hasRoom ? "Another place shows it to more of them." : badges ? "A higher price or fewer limits fit more homes." : "Add a document, and sellers see a badge on your profile.";
  await notify(tx, "PROFILE_QUIET", userId, { profileId: id, tip, views: (await viewsOf(id)).total });
});

/** The database has taken them out of the search because LiberDoor closed the last place they look in. Not weeks later, when that is old news. */
export const tellOffline = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ id: string; publishedAt: Date; userId: string }[]>`
  SELECT profile.id, profile."publishedAt", profile."userId"::text AS "userId"
  FROM public."BuyerProfile" profile JOIN public."User" buyer ON buyer.id = profile."userId" AND ${REAL}
  WHERE profile.status = 'DRAFT' AND profile."publishedAt" IS NOT NULL AND profile."hiddenAt" IS NULL AND profile."updatedAt" > ${daysAgo(7)}
    AND NOT EXISTS (
      SELECT 1 FROM public."Notification" told
      WHERE told."userId" = profile."userId" AND told."eventKey" = 'PROFILE_OFFLINE:' || profile.id || ':' || (extract(epoch FROM profile."publishedAt") * 1000)::bigint)
    AND profile.id <> ALL (${skip}::text[])
  ORDER BY profile."updatedAt" LIMIT 1 FOR NO KEY UPDATE OF profile SKIP LOCKED`,
async (tx, { id, publishedAt, userId }) => {
  const { areas } = answersOf(await tx.buyerProfile.findUniqueOrThrow({ select: ownProfileSelect, where: { id } }));
  await notify(tx, "PROFILE_OFFLINE", userId, { gone: listOf(areas.filter(({ closed }) => closed).map(({ name }) => name), "or"), profileId: id, published: publishedAt.getTime() });
});

export const jobs: Job[] = [
  { every: 60, name: "Pause buyers who are away", run: async ({ deadline }) => ({ asked: await askAbsent(deadline), paused: await pauseAbsent(deadline) }) },
  { every: 60, name: "Remind buyers to publish", run: async ({ deadline }) => ({ reminded: await remindUnfinished(deadline) }) },
  { every: 60, name: "Tell buyers what helps", run: async ({ deadline }) => ({ told: await cheerQuiet(deadline) }) },
  { every: 10, name: "Tell buyers their places are closed", run: async ({ deadline }) => ({ told: await tellOffline(deadline) }) },
];
