import { expect, it, vi } from "vitest";
import { asOutage } from "./outage";

it("knows a database that nobody answers for by what Prisma really throws", async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:9/postgres"); // the port where nothing listens
  const { prisma } = await import("@liber/db");
  for (const ask of [() => prisma.$queryRaw`SELECT 1`, () => prisma.user.count(), () => prisma.$transaction((tx) => tx.user.count())]) {
    const error = await ask().then(() => null, (thrown: unknown) => thrown);
    expect([error !== null, asOutage(error)]).toEqual([true, expect.objectContaining({ code: "UNAVAILABLE" })]);
  }
});
