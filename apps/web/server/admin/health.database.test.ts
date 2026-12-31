import { afterEach, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { JOBS } from "../jobs/list";
import { undone } from "../test/database";
import { checkup } from "./health";

const files = vi.hoisted(() => ({ answer: true }));
vi.mock("../uploads/storage", async (original) => ({ ...await original<object>(), filesAnswer: async () => files.answer }));
afterEach(() => { files.answer = true; vi.unstubAllEnvs(); });

/** Everything ran just now, except for these. */
async function ran(tx: Tx, ...failed: string[]) {
  const at = new Date();
  await tx.jobRun.createMany({ data: JOBS.map(({ name }) => ({ error: failed.includes(name) ? "Stripe did not answer." : null, finishedAt: at, job: name, ok: !failed.includes(name), startedAt: at })) });
}
const check = async (name: string) => (await checkup()).checks.find((one) => one.name === name)!;

it("says in a sentence each how things stand, and what to do about what is wrong", () => undone(async (tx) => {
  await ran(tx);
  expect((await checkup()).checks.map(({ name }) => name)).toEqual(["Emails", "Payments", "Deadlines and reminders", "Photos and papers"]);
  for (const name of ["Payments", "Deadlines and reminders", "Photos and papers"]) expect(await check(name)).toMatchObject({ troubles: [] });
  files.answer = false;
  expect((await check("Photos and papers")).troubles).toMatchObject([{ text: "Nobody can send or open photos and papers right now.", todo: expect.any(String) }]);
}));

it("tells real money from test cards and from no payments at all", () => undone(async (tx) => {
  await ran(tx);
  expect((await check("Payments")).text).toContain("They are off");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
  vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
  expect((await check("Payments")).text).toContain("Only test cards work");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_x");
  expect((await check("Payments")).text).toBe("People can pay for plans and ID checks.");
}));

it("counts a job that asks Stripe as payments, and not once more as a job", () => undone(async (tx) => {
  await ran(tx, "Plans");
  expect((await check("Payments")).troubles).toHaveLength(1);
  expect((await check("Deadlines and reminders")).troubles).toEqual([]);
  await tx.jobRun.deleteMany();
  await ran(tx, "Expire invites");
  expect((await check("Payments")).troubles).toEqual([]);
  expect((await check("Deadlines and reminders")).troubles).toMatchObject([{ text: '"Expire invites" failed.', todo: expect.stringContaining("tried again by itself") }]);
}));
