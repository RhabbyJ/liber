import { PrismaPg } from "@prisma/adapter-pg";
import type pg from "pg";
import { PrismaClient } from "./generated/client";
import { createDatabasePool } from "./pool";
export { Prisma } from "./generated/client";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required.");
}

// Pages and routes are bundled apart, each with its own copy of the Prisma runtime, and a Prisma.sql fragment only works
// with the client of its own copy. So every copy has its own client, and all of them share one set of connections.
const shared = globalThis as unknown as { liberDatabasePool?: pg.Pool };
shared.liberDatabasePool ??= createDatabasePool();

export const prisma = new PrismaClient({ adapter: new PrismaPg(shared.liberDatabasePool, { disposeExternalPool: true }) });
