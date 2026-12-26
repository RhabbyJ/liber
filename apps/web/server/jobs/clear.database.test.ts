import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { person, undone } from "../test/database";
import { clearOld } from "./clear";

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

it("removes what is old and finished, and nothing that still counts", () => undone(async (tx) => {
  const userId = await person(tx, ["BUYER"]);
  const told = (id: string, days: number) => ({ body: "", createdAt: daysAgo(days), eventKey: id, href: "/", id, title: "", type: "INVITE_MISSED", userId });
  await tx.notification.createMany({ data: [told("old", 181), told("young", 179)] });

  const mail = (id: string, days: number, status: "CANCELLED" | "FAILED" | "PENDING" | "SENT") => ({
    createdAt: daysAgo(days), data: {}, id, idempotencyKey: id, kind: "MESSAGE", status, userId, ...(status === "SENT" ? { sentAt: daysAgo(days) } : {}),
  });
  const finished = (["CANCELLED", "FAILED", "SENT"] as const).flatMap((status) => [mail(`old ${status}`, 61, status), mail(`young ${status}`, 59, status)]);
  await tx.emailOutbox.createMany({ data: [...finished, mail("old PENDING", 61, "PENDING")] });

  const job = `clear ${randomUUID()}`;
  const run = (days: number, more: { ok?: boolean; result?: Record<string, number> } = {}) => ({ finishedAt: daysAgo(days), id: randomUUID(), job, ok: true, startedAt: daysAgo(days), ...more });
  const kept = [run(20, { ok: false }), run(20, { result: { sent: 1 } }), run(0.5), run(0.1)];
  await tx.jobRun.createMany({ data: [run(31, { result: { sent: 1 } }), run(31, { ok: false }), run(2), ...kept] });
  // A job that has been quiet for a week: its last run is all that says it ever ran.
  const quiet = { ...run(7), job: `${job} quiet` };
  await tx.jobRun.create({ data: quiet });

  // A limit that still counts must survive, or somebody could try passwords again too early.
  await tx.$executeRaw`
    INSERT INTO app_private.rate_limit_buckets (namespace, key_hash, hit_count, window_seconds, window_started_at, expires_at, updated_at)
    SELECT 'clear-test', lpad(minutes::text, 64, '0'), 3, 60, now() - interval '1 hour', now() + make_interval(mins => minutes - 10), now() FROM unnest(ARRAY[5, 15]) minutes`;

  const did = await clearOld(Date.now() + 20_000);
  expect(did).toMatchObject({ emails: expect.any(Number), "job records": expect.any(Number), notifications: expect.any(Number), "rate limits": expect.any(Number) });
  expect((await tx.notification.findMany({ where: { userId } })).map(({ id }) => id)).toEqual(["young"]);
  expect((await tx.emailOutbox.findMany({ orderBy: { id: "asc" }, where: { userId } })).map(({ id }) => id)).toEqual(["old PENDING", "young CANCELLED", "young FAILED", "young SENT"]);
  expect((await tx.jobRun.findMany({ where: { job } })).map(({ id }) => id).sort()).toEqual(kept.map(({ id }) => id).sort());
  expect(await tx.jobRun.count({ where: { job: quiet.job } })).toBe(1);
  expect(await tx.$queryRaw`SELECT ltrim(key_hash, '0') AS left FROM app_private.rate_limit_buckets WHERE namespace = 'clear-test'`).toEqual([{ left: "15" }]);
}));

it("stops when its time is over", () => undone(async () => {
  expect(await clearOld(Date.now() - 1)).toEqual({ emails: 0, "job records": 0, notifications: 0, "rate limits": 0 });
}));
