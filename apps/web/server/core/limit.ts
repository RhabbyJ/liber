import { prisma } from "@liber/db";
import { createHmac } from "node:crypto";
import { rateLimited } from "./errors";
import { pepper } from "./pepper";

export type Limit = {
  max: number;
  /** What is counted, for example "invite-send". */
  name: string;
  /** The window in seconds. */
  per: number;
};

/** Counts one use for this person or address. The database keeps the count, so every server sees the same one. */
export async function count({ max, name, per }: Limit, who: string) {
  const [row] = await prisma.$queryRaw<{ allowed: boolean; retryAfter: number }[]>`
    SELECT allowed, retry_after_seconds AS "retryAfter" FROM app_private.consume_rate_limit(${name}, ${hashed(who)}, ${max}::integer, ${per}::integer)
  `;
  return row;
}

/** Counts one use and refuses when the window is used up. */
export async function limit(rule: Limit, who: string) {
  const { allowed, retryAfter } = await count(rule, who);
  if (!allowed) throw rateLimited(retryAfter);
}

/** Takes one use back that came to nothing. */
export const giveBack = ({ name }: Limit, who: string) => prisma.$executeRaw`
  UPDATE app_private.rate_limit_buckets SET hit_count = hit_count - 1 WHERE namespace = ${name} AND key_hash = ${hashed(who)} AND hit_count > 1`;

/** The table holds no addresses and no account ids. */
const hashed = (who: string) => createHmac("sha256", pepper()).update(who.trim() || "unknown").digest("hex");
