import { prisma, Prisma } from "@liber/db";
import { inTransaction } from "../core/db";
import { reportError } from "../core/report";
import { summarizeError } from "../error-summary";
import type { Job } from "./job";
import { JOBS } from "./list";

/** One request may take 60 seconds on Vercel. Every job stops by then, and what is left waits for the next minute. */
const BUDGET_MS = 45_000;
/** With less time than this a job would hardly begin, and still count as having run. */
const WORTH_STARTING_MS = 5_000;
/** How far a job may go past its own deadline before it is given up. */
const GRACE_MS = 5_000;
/** At the same time: as many as there are database connections in production. */
const LANES = 2;
/** The clock is not exact. Without this, a job due every minute would now and then skip one. */
const EARLY_SECONDS = 20;
/** What failed is tried again after this many minutes, also when it only runs once a day. */
const RETRY_MINUTES = 10;
/** The longest a request can live. A run without an end after this was cut off. */
export const CUT_OFF_SECONDS = 90;
export const CUT_OFF = "It was cut off before it finished.";

export type Outcome = { error?: string; name: string; ok: boolean; result?: Record<string, number> };

/** Starts whatever is due, longest overdue first. Any number of runners may do this at once: each job runs in one of them. */
export async function runDueJobs(jobs: Job[] = JOBS, { budget = BUDGET_MS, grace = GRACE_MS, lanes = LANES } = {}): Promise<Outcome[]> {
  const end = Date.now() + budget;
  const due = await prisma.$queryRaw<{ name: string }[]>`SELECT name FROM (${dueNow(jobs)}) due ORDER BY since NULLS FIRST`;
  const waiting = due.map(({ name }) => jobs.find((job) => job.name === name)!);
  const outcomes: Outcome[] = [];
  await Promise.all(Array.from({ length: lanes }, async () => {
    for (let job = waiting.shift(); job && Date.now() < end - WORTH_STARTING_MS; job = waiting.shift()) {
      const outcome = await runJob(job, end, grace);
      if (outcome) outcomes.push(outcome);
    }
  }));
  return outcomes;
}

/** Those that have never run, or not for as long as they ask for, and that nobody is running at the moment. */
function dueNow(jobs: Job[]) {
  return Prisma.sql`
    SELECT wanted.name, last."startedAt" + make_interval(mins => wanted.every) AS since
    FROM unnest(${jobs.map(({ name }) => name)}::text[], ${jobs.map(({ every }) => every)}::integer[]) AS wanted(name, every)
    LEFT JOIN LATERAL (
      SELECT "startedAt", "finishedAt", ok FROM public."JobRun" WHERE job = wanted.name ORDER BY "startedAt" DESC LIMIT 1
    ) last ON true
    WHERE last."startedAt" IS NULL OR (
      last."startedAt" <= now() - make_interval(mins => CASE WHEN last.ok THEN wanted.every ELSE least(wanted.every, ${RETRY_MINUTES}::integer) END, secs => ${-EARLY_SECONDS}::integer)
      AND (last."finishedAt" IS NOT NULL OR last."startedAt" < now() - make_interval(secs => ${CUT_OFF_SECONDS}::integer)))`;
}

/** Null when another runner was faster. */
async function runJob(job: Job, end: number, grace: number): Promise<Outcome | null> {
  const { name } = job;
  let run: string | undefined;
  try {
    const claimed = await claim(job);
    if (!claimed) return null;
    run = claimed.run;
    if (claimed.cutOff && await isNews(name, CUT_OFF)) await reportError(`Job "${name}" failed.`, new Error(CUT_OFF));
    const deadline = Math.min(end, Date.now() + (job.seconds ?? 20) * 1000);
    const result = await within(Promise.resolve().then(() => job.run({ deadline, now: new Date() })), deadline + grace);
    await finish(run, { ok: true, result });
    return { name, ok: true, result };
  } catch (error) {
    const text = inWords(error);
    try {
      if (run) await finish(run, { error: text, ok: false });
      // It could not even begin. Without a record it would be news every minute, and nobody would see it.
      else await prisma.$executeRaw`INSERT INTO public."JobRun" (job, "finishedAt", ok, error) VALUES (${name}, now(), false, ${text})`;
      if (await isNews(name, text)) await reportError(`Job "${name}" failed.`, error);
    } catch (unrecorded) {
      await reportError(`Job "${name}" failed, and so did writing that down.`, unrecorded);
    }
    return { error: text, name, ok: false };
  }
}

/** Takes the job for this runner. The lock makes two runners ask one after the other, and the second one sees the first one's run. */
async function claim(job: Job) {
  return inTransaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`job:${job.name}`}, 0)) IS NULL AS locked`;
    const [run] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO public."JobRun" (job) SELECT name FROM (${dueNow([job])}) due RETURNING id::text`;
    if (!run) return null;
    const cutOff = await tx.$executeRaw`
      UPDATE public."JobRun" SET "finishedAt" = now(), ok = false, error = ${CUT_OFF} WHERE job = ${job.name} AND "finishedAt" IS NULL AND id <> ${run.id}::uuid`;
    return { cutOff: cutOff > 0, run: run.id };
  });
}

/** A run that changed nothing is kept without counts, so that it can be cleared away sooner. */
async function finish(run: string, { error = null, ok, result = {} }: { error?: string | null; ok: boolean; result?: Record<string, number> }) {
  const counts = Object.fromEntries(Object.entries(result).filter(([, count]) => count !== 0));
  await prisma.$executeRaw`
    UPDATE public."JobRun" SET "finishedAt" = clock_timestamp(), ok = ${ok}, error = ${error}, result = ${Object.keys(counts).length ? JSON.stringify(counts) : null}::jsonb
    WHERE id = ${run}::uuid`;
}

/** True the first time a job fails in this way, and again only after a day without it. Other numbers in the text do not make it another problem. */
async function isNews(name: string, error: string) {
  const [{ times }] = await prisma.$queryRaw<{ times: number }[]>`
    SELECT count(*)::integer AS times FROM (
      SELECT 1 FROM public."JobRun" WHERE job = ${name} AND ok = false AND "startedAt" > now() - interval '1 day'
        AND regexp_replace(error, '[0-9]+', '', 'g') = regexp_replace(${error}, '[0-9]+', '', 'g') LIMIT 2) same`;
  return times < 2;
}

/** What went wrong, for the health page: codes and a sentence without addresses or anything people typed. */
function inWords(error: unknown) {
  const { code, dbCode, message } = summarizeError(error);
  return [code, dbCode, message].filter(Boolean).join(" ");
}

/** Waits for a job, but not for ever: one that hangs must not keep the others from running or the request from ending. */
async function within<T>(work: Promise<T>, until: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("It did not stop in time.")), Math.max(0, until - Date.now()));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}
