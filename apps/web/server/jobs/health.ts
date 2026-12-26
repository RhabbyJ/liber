import { prisma } from "@liber/db";
import { countOf, dateTime } from "../../lib/format";
import { IN_SETTINGS, mailHealth, type Trouble } from "../notify/health";
import type { Job } from "./job";
import { JOBS } from "./list";
import { CUT_OFF, CUT_OFF_SECONDS } from "./runner";

type Run = { error: string | null; finishedAt: Date | null; ok: boolean | null; startedAt: Date };

/** NEW: has not had its first turn yet. LATE: the clock calls, or should, and it does not run. */
export type JobState = "FAILED" | "LATE" | "NEW" | "OK" | "RUNNING";
export type JobHealth = {
  /** What it did in the last 24 hours, as counts. */
  did: Record<string, number>;
  error: string | null;
  every: number;
  lastRun: string | null;
  name: string;
  seconds: number | null;
  state: JobState;
};

/** The clock calls once a minute. After this many without a call it has stopped. */
const CLOCK_STOPPED_MINUTES = 5;

export function stateOf({ every }: Pick<Job, "every">, run: Run | null, now: Date): JobState {
  if (!run) return "NEW";
  const seconds = (now.getTime() - run.startedAt.getTime()) / 1000;
  if (!run.finishedAt) return seconds > CUT_OFF_SECONDS ? "FAILED" : "RUNNING";
  if (!run.ok) return "FAILED";
  return seconds > (every + Math.max(CLOCK_STOPPED_MINUTES, every / 10)) * 60 ? "LATE" : "OK";
}

/** Every job with its last run and what it did today. */
export async function jobHealth(jobs: Job[] = JOBS, now = new Date()): Promise<JobHealth[]> {
  const names = jobs.map(({ name }) => name);
  const [runs, done] = await Promise.all([
    prisma.$queryRaw<(Run & { name: string })[]>`
      SELECT wanted.name, last.* FROM unnest(${names}::text[]) AS wanted(name)
      JOIN LATERAL (
        SELECT "startedAt", "finishedAt", ok, error FROM public."JobRun" WHERE job = wanted.name ORDER BY "startedAt" DESC LIMIT 1
      ) last ON true`,
    prisma.$queryRaw<{ did: Record<string, number>; name: string }[]>`
      SELECT job AS name, jsonb_object_agg(what, times) AS did FROM (
        SELECT job, count.key AS what, sum(count.value::integer) AS times
        FROM public."JobRun" run CROSS JOIN LATERAL jsonb_each_text(run.result) count
        WHERE job = ANY(${names}::text[]) AND "startedAt" > now() - interval '1 day' GROUP BY job, count.key
      ) counts GROUP BY job`,
  ]);
  return jobs.map((job) => {
    const run = runs.find(({ name }) => name === job.name) ?? null;
    const state = stateOf(job, run, now);
    return {
      did: done.find(({ name }) => name === job.name)?.did ?? {},
      error: state === "FAILED" ? run!.error ?? CUT_OFF : null,
      every: job.every,
      lastRun: run?.startedAt.toISOString() ?? null,
      name: job.name,
      seconds: run?.finishedAt ? Math.max(0, (run.finishedAt.getTime() - run.startedAt.getTime()) / 1000) : null,
      state,
    };
  });
}

/** When the clock last called, or null when it never has. */
const lastCall = (jobs: JobHealth[]) => jobs.reduce<string | null>((latest, { lastRun }) => (lastRun && (!latest || lastRun > latest) ? lastRun : latest), null);

/** Vercel calls once a minute, with CRON_SECRET (clock.ts). */
const startTheClock = () => (process.env.CRON_SECRET
  ? "To start it, go to vercel.com, open the project, then Settings and Cron Jobs. Its log there says what went wrong."
  : `CRON_SECRET is not set. ${IN_SETTINGS}`);

/** The jobs' part of what is wrong. A stopped clock is one problem, not one for each job. */
export function jobTroubles(jobs: JobHealth[], now = new Date()): Trouble[] {
  if (!jobs.length) return [];
  const last = lastCall(jobs);
  if (!last || now.getTime() - Date.parse(last) > CLOCK_STOPPED_MINUTES * 60_000) {
    return [{ text: `The clock ${last ? `stopped on ${dateTime(last)}` : "has never run"}. Without it nothing expires, and nobody gets a reminder or an email.`, todo: startTheClock() }];
  }
  const [failed, late] = (["FAILED", "LATE"] as const).map((state) => jobs.filter((job) => job.state === state));
  return [
    ...(failed.length ? [failed.length === 1 ? `"${failed[0].name}" failed.` : `${countOf(failed.length, "job")} failed.`] : []),
    ...(late.length ? [late.length === 1 ? `"${late[0].name}" is late.` : `${countOf(late.length, "job")} are late.`] : []),
  ].map((text) => ({ text }));
}

/** What is wrong with the jobs and the mail right now, for the first page of the admins. The health page says what to do about it. */
export async function troubles(): Promise<{ href: string; text: string }[]> {
  const [jobs, mail] = await Promise.all([jobHealth(), mailHealth()]);
  return [...jobTroubles(jobs), ...mail.troubles].map(({ text }) => ({ href: "/admin/health", text }));
}
