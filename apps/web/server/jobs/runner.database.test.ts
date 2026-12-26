import { randomUUID } from "node:crypto";
import { prisma } from "@liber/db";
import { NextRequest } from "next/server";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../app/api/maintenance/run/route";
import { inTransaction } from "../core/db";
import { reportError } from "../core/report";
import { undone } from "../test/database";
import { isTheClock } from "./clock";
import { jobHealth, jobTroubles } from "./health";
import type { Job } from "./job";
import { CUT_OFF, runDueJobs } from "./runner";

vi.mock("../core/db", async (original) => {
  const real = await original<typeof import("../core/db")>();
  return { ...real, inTransaction: vi.fn(real.inTransaction) };
});
vi.mock("../core/report", () => ({ reportError: vi.fn(async () => undefined) }));
vi.mock("./list", () => ({ JOBS: [] }));

const reported = vi.mocked(reportError);
/** Names nobody else uses, because some of these tests need runners with connections of their own. */
const mark = `test ${randomUUID()}`;
const job = (name: string, run: Job["run"] = async () => ({}), every = 1): Job => ({ every, name: `${mark} ${name}`, run });
const runsOf = ({ name }: Job) => prisma.jobRun.findMany({ orderBy: { startedAt: "asc" }, where: { job: name } });
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const ran = ({ name }: Job, minutes: number, data: { error?: string; finishedAt?: null; ok?: boolean | null } = {}) =>
  prisma.jobRun.create({ data: { finishedAt: ago(minutes), job: name, ok: true, startedAt: ago(minutes), ...data } });

afterEach(() => { reported.mockClear(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.jobRun.deleteMany({ where: { job: { startsWith: mark } } }); });

describe("what is due", () => {
  it("starts a job that never ran, records what it did, and leaves it alone until its time has come again", () => undone(async () => {
    const run = vi.fn(async () => ({ expired: 2, reminded: 0 }));
    const expire = job("expire", run, 5);
    expect(await runDueJobs([expire])).toEqual([{ name: expire.name, ok: true, result: { expired: 2, reminded: 0 } }]);
    expect(await runsOf(expire)).toMatchObject([{ error: null, finishedAt: expect.any(Date), ok: true, result: { expired: 2 } }]);
    expect(await runDueJobs([expire])).toEqual([]);
    expect(run).toHaveBeenCalledTimes(1);
  }));

  it.each([
    ["five minutes ago", 5, {}, true],
    ["a few seconds early, because no clock is exact", 4.8, {}, true],
    ["two minutes ago", 2, {}, false],
    ["just now by another runner that is still at it", 1, { finishedAt: null, ok: null }, false],
    ["by a runner that was cut off", 6, { finishedAt: null, ok: null }, true],
  ])("a job for every five minutes that ran %s: %#", (_, minutes, how, due) => undone(async () => {
    const five = job("five", undefined, 5);
    await ran(five, minutes, how);
    expect(await runDueJobs([five])).toHaveLength(due ? 1 : 0);
  }));

  it("tries a failed one again after ten minutes, also when it only runs once a day", () => undone(async () => {
    const daily = job("daily", undefined, 1_440);
    await ran(daily, 5, { error: "x", ok: false });
    expect(await runDueJobs([daily])).toEqual([]);
    await prisma.jobRun.updateMany({ data: { startedAt: ago(11) }, where: { job: daily.name } });
    expect(await runDueJobs([daily])).toHaveLength(1);
  }));

  it("begins with what has waited longest", () => undone(async () => {
    const order: string[] = [];
    const [a, b, c] = ["a", "b", "c"].map((name) => job(name, async () => { order.push(name); return {}; }));
    await ran(a, 3);
    await ran(b, 30);
    await runDueJobs([a, b, c], { lanes: 1 });
    expect(order).toEqual(["c", "b", "a"]);
  }));
});

describe("a job that goes wrong", () => {
  it("does not stop the others, and says why without private data", () => undone(async () => {
    const bad = job("bad", async () => { throw new Error("No answer for nora@liber.test at https://secret.example/token"); });
    const good = job("good", async () => ({ sent: 1 }));
    const outcomes = await runDueJobs([bad, good]);
    expect(outcomes).toHaveLength(2);
    expect(outcomes.find(({ name }) => name === good.name)).toMatchObject({ ok: true });
    expect(await runsOf(bad)).toMatchObject([{ error: "No answer for [email] at [url]", ok: false, result: null }]);
  }));

  it("is given up when it hangs, and the others still get their turn", () => undone(async () => {
    const hanging = job("hanging", () => new Promise<never>(() => undefined));
    const good = job("good");
    const outcomes = await runDueJobs([{ ...hanging, seconds: 0 }, good], { grace: 50, lanes: 1 });
    expect(outcomes.map(({ ok }) => ok).sort()).toEqual([false, true]);
    expect(await runsOf(hanging)).toMatchObject([{ error: "It did not stop in time.", ok: false }]);
  }));

  it("leaves what does not fit for the next minute, unrecorded", () => undone(async () => {
    const [first, second] = [job("first", async () => { await new Promise((done) => setTimeout(done, 80)); return {}; }), job("second")];
    await ran(first, 9);
    await ran(second, 3);
    expect((await runDueJobs([first, second], { budget: 5_050, lanes: 1 })).map(({ name }) => name)).toEqual([first.name]);
    expect(await runsOf(second)).toHaveLength(1);
  }));

  it("is reported once a day, not once a minute, whatever numbers its text holds", () => undone(async () => {
    let row = 0;
    const bad = job("bad", async () => { row += 1; throw new Error(`Row ${row} is broken`); });
    for (let minute = 3; minute > 0; minute -= 1) {
      await runDueJobs([bad]);
      await prisma.jobRun.updateMany({ data: { startedAt: ago(minute * 2) }, where: { finishedAt: { not: null }, job: bad.name, startedAt: { gt: ago(1) } } });
    }
    expect(await runsOf(bad)).toHaveLength(3);
    expect(reported).toHaveBeenCalledTimes(1);
    await prisma.jobRun.updateMany({ data: { startedAt: ago(1_500) }, where: { job: bad.name } });
    await runDueJobs([bad]);
    expect(reported).toHaveBeenCalledTimes(2);
  }));

  it("leaves a record when it cannot even begin, so it is seen and reported once", () => undone(async () => {
    const unlucky = job("unlucky");
    for (let minute = 2; minute > 0; minute -= 1) {
      vi.mocked(inTransaction).mockRejectedValueOnce(new Error("Too many connections"));
      expect(await runDueJobs([unlucky])).toMatchObject([{ error: "Too many connections", ok: false }]);
      await prisma.jobRun.updateMany({ data: { finishedAt: ago(minute * 2), startedAt: ago(minute * 2) }, where: { job: unlucky.name, startedAt: { gt: ago(1) } } });
    }
    expect((await jobHealth([unlucky]))[0]).toMatchObject({ error: "Too many connections", state: "FAILED" });
    expect(reported).toHaveBeenCalledTimes(1);
    expect(await runDueJobs([unlucky])).toMatchObject([{ ok: true }]);
  }));

  it("is recorded as cut off by the next run, and reported", () => undone(async () => {
    const lost = job("lost");
    await ran(lost, 6, { finishedAt: null, ok: null });
    expect(await runDueJobs([lost])).toMatchObject([{ ok: true }]);
    expect(await runsOf(lost)).toMatchObject([{ error: CUT_OFF, ok: false }, { ok: true }]);
    expect(reported).toHaveBeenCalledTimes(1);
  }));
});

it("runs each job once when several runners start in the same moment", async () => {
  const run = vi.fn(async () => ({ sent: 1 }));
  const shared = Array.from({ length: 10 }, (_, number) => job(`shared ${number}`, run));
  // With their connections already open they truly come at the same moment, and go for the same jobs in the same order.
  await Promise.all(Array.from({ length: 4 }, () => prisma.$queryRaw`SELECT pg_sleep(0.1) IS NULL AS open`));
  const outcomes = await Promise.all(Array.from({ length: 4 }, () => runDueJobs(shared, { lanes: 1 })));
  expect(outcomes.flat()).toHaveLength(shared.length);
  expect(run).toHaveBeenCalledTimes(shared.length);
  expect(await prisma.jobRun.count({ where: { job: { in: shared.map(({ name }) => name) } } })).toBe(shared.length);
});

describe("the address the clock calls", () => {
  const call = (authorization?: string) => GET(new NextRequest("http://localhost/api/maintenance/run", { headers: authorization ? { authorization } : {} }));

  it("only answers to the exact secret, and to nobody when none is set", async () => {
    vi.stubEnv("CRON_SECRET", "a-secret-for-this-test");
    for (const wrong of [undefined, "", "Bearer ", "a-secret-for-this-test", "Bearer a-secret-for-this-tesT", "Bearer a-secret-for-this-test ", "bearer a-secret-for-this-test"]) {
      expect(isTheClock(wrong ?? null), String(wrong)).toBe(false);
    }
    expect((await call()).status).toBe(401);
    expect((await call("Bearer nonsense")).status).toBe(401);
    const answer = await call("Bearer a-secret-for-this-test");
    expect([answer.status, answer.headers.get("cache-control"), await answer.json()]).toEqual([200, expect.stringContaining("no-store"), { jobs: [] }]);
    expect(isTheClock("Bearer undefined", undefined)).toBe(false);
    expect(isTheClock("Bearer ", "")).toBe(false);
  });
});

describe("the health of the jobs", () => {
  it("tells apart what is fine, late, failed, running and new, and adds up the day", () => undone(async () => {
    const [fine, late, failed, cutOff, running, fresh] = ["fine", "late", "failed", "cut off", "running", "fresh"].map((name) => job(name, undefined, 5));
    await prisma.jobRun.create({ data: { finishedAt: ago(8), job: fine.name, ok: true, result: { sent: 2 }, startedAt: ago(8) } });
    await prisma.jobRun.create({ data: { finishedAt: ago(3), job: fine.name, ok: true, result: { failed: 1, sent: 3 }, startedAt: ago(3) } });
    await prisma.jobRun.create({ data: { finishedAt: ago(1_600), job: fine.name, ok: true, result: { sent: 50 }, startedAt: ago(1_600) } });
    await ran(late, 11);
    await ran(failed, 1, { error: "Resend did not answer.", ok: false });
    await ran(cutOff, 2, { finishedAt: null, ok: null });
    await ran(running, 0.5, { finishedAt: null, ok: null });
    const health = await jobHealth([fine, late, failed, cutOff, running, fresh]);
    expect(health.map(({ state }) => state)).toEqual(["OK", "LATE", "FAILED", "FAILED", "RUNNING", "NEW"]);
    expect(health[0].did).toEqual({ failed: 1, sent: 5 });
    expect([health[2].error, health[3].error]).toEqual(["Resend did not answer.", CUT_OFF]);
    expect(jobTroubles(health)).toEqual([{ text: "2 jobs failed." }, { text: expect.stringMatching(/" is late\.$/) }]);
  }));

  it("calls a stopped clock one problem, not one for each job, and says where it is started", () => undone(async () => {
    vi.stubEnv("CRON_SECRET", undefined);
    const jobs = [job("a"), job("b", undefined, 60)];
    expect(jobTroubles(await jobHealth(jobs))).toEqual([{
      text: "The clock has never run. Without it nothing expires, and nobody gets a reminder or an email.", todo: expect.stringMatching(/^CRON_SECRET is not set\. .*Environment Variables/),
    }]);
    vi.stubEnv("CRON_SECRET", "a-secret-for-this-test");
    await ran(jobs[0], 7);
    await ran(jobs[1], 9);
    expect(jobTroubles(await jobHealth(jobs))).toEqual([{
      text: expect.stringMatching(/^The clock stopped on .+\sPT\. Without it nothing expires/), todo: expect.stringContaining("Settings and Cron Jobs"),
    }]);
    await ran(jobs[0], 1);
    expect(jobTroubles(await jobHealth(jobs))).toEqual([]);
  }));
});
