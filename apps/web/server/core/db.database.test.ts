import { prisma } from "@liber/db";
import { expect, it } from "vitest";
import { inTransaction, type Tx } from "./db";
import { asOutage } from "./outage";

it("waits five seconds for somebody else's change, and the database itself gives up", async () => {
  const limits = (tx: Tx) => tx.$queryRaw`SELECT current_setting('lock_timeout') AS wait, current_setting('statement_timeout') AS change`;
  expect(await inTransaction(limits)).toEqual([{ change: "10s", wait: "5s" }]);
  // Only as long as the change: the next request gets the same connection.
  expect(await prisma.$transaction(limits)).not.toEqual([{ change: "10s", wait: "5s" }]);

  const { id } = await prisma.serviceArea.findFirstOrThrow({ select: { id: true } });
  const hold = (tx: Tx) => tx.$queryRaw`SELECT 1 FROM service_areas WHERE id = ${id} FOR UPDATE`;
  await prisma.$transaction(async (somebodyElse) => {
    await hold(somebodyElse);
    for (const wait of [hold, (tx: Tx) => tx.serviceArea.updateMany({ data: { active: true }, where: { id } })]) {
      const refused: unknown = await inTransaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '80ms'`; // so that nobody waits for this test
        await wait(tx);
      }).then(() => null, (error: unknown) => error);
      expect(asOutage(refused)).toMatchObject({ code: "UNAVAILABLE" });
    }
  });
});
