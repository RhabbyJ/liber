import { prisma } from "@liber/db";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { home, undone } from "../test/database";
import { jobs } from "./jobs";
import { account } from "./supabase.test-helper";

const [{ run }] = jobs as [(typeof jobs)[number]];
const tidy = () => run({ deadline: Date.now() + 10_000, now: new Date() });

/** Somebody signed up with this address `days` ago and never came back. */
async function signedUp(tx: Tx, email: string, days = 31) {
  const id = await account(tx, { confirmed: false, email, password: "seven green doors", roles: ["SELLER"] });
  await tx.$executeRaw`UPDATE auth.users SET created_at = now() - make_interval(days => ${days}::integer) WHERE id = ${id}::uuid`;
  return id;
}
const left = async (tx: Tx, id: string) => ({
  account: Boolean((await tx.$queryRaw<unknown[]>`SELECT 1 FROM auth.users WHERE id = ${id}::uuid`).length), person: await tx.user.count({ where: { id } }) === 1,
});

describe("sign-ups that nobody confirmed", () => {
  it("are gone after a month, and the address is free again", () => undone(async (tx) => {
    const [old, young] = [await signedUp(tx, "old.jobs@liber.test"), await signedUp(tx, "young.jobs@liber.test", 29)];
    expect((await tidy()).removed).toBeGreaterThanOrEqual(1);
    expect(await left(tx, old)).toEqual({ account: false, person: false });
    expect(await left(tx, young)).toEqual({ account: true, person: true });
    expect(await tidy()).toEqual({ removed: 0 });
  }));

  it("stay while anything is going on with them", () => undone(async (tx) => {
    const kept: Record<string, (id: string) => Promise<unknown>> = {
      "a code was sent this month": (id) => tx.$executeRaw`UPDATE auth.users SET confirmation_sent_at = now() - interval '9 days' WHERE id = ${id}::uuid`,
      "a new password was asked for": (id) => tx.$executeRaw`UPDATE auth.users SET recovery_sent_at = now() - interval '9 days' WHERE id = ${id}::uuid`,
      "Supabase changed something this month": (id) => tx.$executeRaw`UPDATE auth.users SET updated_at = now() - interval '9 days' WHERE id = ${id}::uuid`,
      "the address is confirmed": (id) => tx.$executeRaw`UPDATE auth.users SET email_confirmed_at = now() WHERE id = ${id}::uuid`,
      "somebody has been inside": (id) => tx.user.update({ data: { lastActiveAt: new Date() }, where: { id } }),
      "an admin": (id) => tx.user.update({ data: { roles: ["ADMIN"] }, where: { id } }),
      "suspended": (id) => tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: "Asked buyers for money" }, where: { id } }),
      "a buyer profile": (id) => tx.buyerProfile.create({ data: { userId: id } }),
      "a home": (id) => home(tx, id),
    };
    const ids: Record<string, string> = {};
    for (const [why, happens] of Object.entries(kept)) {
      ids[why] = await signedUp(tx, `${why.replace(/\W+/g, ".").toLowerCase()}.jobs@liber.test`);
      await happens(ids[why]!);
    }
    await tidy();
    for (const [why, id] of Object.entries(ids)) expect(await left(tx, id), why).toEqual({ account: true, person: true });
  }));

  it("wait for nobody: two runs share the work, and one that somebody has just come back to is left alone", async () => {
    // Several connections have to see them, so these are real rows. They go with the job itself.
    const ids: string[] = [];
    await prisma.$transaction(async (tx) => { for (let n = 0; n < 6; n += 1) ids.push(await signedUp(tx as unknown as Tx, `${randomUUID()}.jobs@liber.test`)); });
    const remaining = () => prisma.user.findMany({ select: { id: true }, where: { id: { in: ids } } });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM public."User" WHERE id = ${ids[0]}::uuid FOR UPDATE`;
      await Promise.all([tidy(), tidy()]);
      expect(await remaining()).toEqual([{ id: ids[0] }]);
    });
    await tidy();
    expect(await remaining()).toEqual([]);
  });
});
