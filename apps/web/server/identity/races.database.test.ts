import { prisma } from "@liber/db";
import { afterEach, expect, it, vi } from "vitest";
import { changeMyName } from "../account/me";
import { person } from "../test/database";

const people: string[] = [];
// Two people at the same moment need two real connections, so this makes a real person, who goes when it is over.
afterEach(async () => {
  for (const id of people.splice(0)) await prisma.$transaction([
    prisma.$executeRaw`DELETE FROM public."IdentityCheck" WHERE "userId" = ${id}::uuid`,
    prisma.$executeRaw`DELETE FROM public."SellerAccess" WHERE "userId" = ${id}::uuid`,
    prisma.$executeRaw`DELETE FROM public."User" WHERE id = ${id}::uuid`,
    prisma.$executeRaw`DELETE FROM auth.users WHERE id = ${id}::uuid`,
  ]);
});

it("no other name slips in while an ID is found to match", async () => {
  const userId = await prisma.$transaction((tx) => person(tx, ["SELLER"], "Nora Ellison"));
  people.push(userId);
  const now = new Date();
  let answer: Promise<unknown> | undefined;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM public."User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
    const [{ pid }] = await tx.$queryRaw<[{ pid: number }]>`SELECT pg_backend_pid() AS pid`;
    answer = changeMyName(userId, "Maya Rivera").catch((error: unknown) => error);
    // Asked from outside: within a transaction the list of who waits stays as it was first seen.
    await vi.waitFor(async () => {
      const [{ waiting }] = await prisma.$queryRaw<[{ waiting: bigint }]>`SELECT count(*) AS waiting FROM pg_stat_activity WHERE ${pid} = ANY (pg_blocking_pids(pid))`;
      expect(Number(waiting)).toBeGreaterThan(0);
    }, 3_000);
    await tx.identityCheck.create({ data: { amountCents: 1_900, expiresAt: now, nameOnId: "NORA ELLISON", paidAt: now, status: "VERIFIED", userId, verifiedAt: now } });
  }, { timeout: 5_000 });
  expect(await answer).toMatchObject({ code: "CONFLICT" });
  expect(await prisma.user.findUniqueOrThrow({ select: { name: true }, where: { id: userId } })).toEqual({ name: "Nora Ellison" });
});
