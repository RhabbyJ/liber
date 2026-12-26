import { prisma, type Prisma } from "@liber/db";
import { setTimeout as sleep } from "node:timers/promises";
import { summarizeError } from "../error-summary";

export type Tx = Prisma.TransactionClient;

const ATTEMPTS = 4;
/** Milliseconds for a whole change, and for one wait until somebody else is done with a row. */
const [CHANGE_MS, WAIT_MS] = [10_000, 5_000];

/** Two transactions got in each other's way; running one of them again is safe and usually works. */
export function isConflict(error: unknown) {
  const { code, dbCode } = summarizeError(error);
  // Prisma says P2034 for its own queries but P2010 for raw ones, so the database's code decides.
  return code === "P2034" || dbCode === "40001" || dbCode === "40P01";
}

/** A unique rule refused the row. `constraint` narrows it to one rule. */
export function isUniqueViolation(error: unknown, constraint?: string) {
  const { code, dbCode } = summarizeError(error);
  if (code !== "P2002" && dbCode !== "23505") return false;
  if (!constraint) return true;
  const meta = JSON.stringify((error as { meta?: unknown }).meta ?? "") + String((error as Error).message ?? "");
  return meta.includes(constraint);
}

/**
 * One transaction, tried again when it collides with another. `run` may therefore run more than once:
 * nothing in it may reach outside the database.
 */
export async function inTransaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  const change = async (tx: Tx) => {
    // The database gives up by itself. When only the driver stops waiting, it can undo nothing before the statement is over.
    await tx.$queryRaw`SELECT set_config('lock_timeout', ${String(WAIT_MS)}, true), set_config('statement_timeout', ${String(CHANGE_MS)}, true)`;
    return run(tx);
  };
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(change, { isolationLevel: "ReadCommitted", maxWait: 5_000, timeout: CHANGE_MS });
    } catch (error) {
      if (attempt >= ATTEMPTS || !isConflict(error)) throw error;
      await sleep(10 * 2 ** attempt * (0.5 + Math.random()));
    }
  }
}
