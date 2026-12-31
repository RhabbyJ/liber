import { prisma } from "@liber/db";
import type { Tx } from "../core/db";
import { summarizeError } from "../error-summary";
import { personSelect } from "../people";
import { createSupabaseAdminClient } from "../supabase";
import { accountPerson } from "./names";

/**
 * Supabase signs people in, so it has to hear when an account is suspended or restored. It is another service and can
 * fail, which is why each change is a row first (AuthOperation) and is tried until it worked. LiberDoor itself goes by
 * User.status: a suspended person is out at once, whatever Supabase says. This is the only place that tells Supabase.
 */
type Change = { attempts: number; id: string; type: string; userId: string };
const KINDS = {
  BAN_USER: { ban: "876000h", status: "SUSPENDED" },
  UNBAN_USER: { ban: "none", status: "ACTIVE" },
} as const;

/** After this many tries, about three hours, somebody has to look at it: it stands on the health page until an admin tries again. */
export const TRIES = 8;
/** 2, 4, 8 … minutes, at most an hour. */
const waitMinutes = (attempts: number) => Math.min(60, 2 ** attempts);
/** One try may hang for as long as a request can live. */
const LEASE_MINUTES = 2;

/**
 * In the transaction that changes the status. What was still waiting for this person is settled with it: the newest
 * decision counts, so a suspension that never reached Supabase cannot arrive after it was lifted.
 */
export async function queueSignIn(tx: Tx, userId: string, type: keyof typeof KINDS) {
  await tx.authOperation.updateMany({
    data: { completedAt: new Date(), lastError: null, nextAttemptAt: null, status: "COMPLETED" }, where: { status: { in: ["FAILED", "PENDING"] }, userId },
  });
  await tx.authOperation.create({ data: { idempotencyKey: `${type}:${userId}:${crypto.randomUUID()}`, type, userId }, select: { id: true } });
}

/** Takes the oldest change that is due. One that is just being told is never overtaken by the next one of the same person. */
async function claim(userId?: string) {
  const [change] = await prisma.$queryRaw<Change[]>`
    UPDATE public."AuthOperation" SET status = 'PROCESSING', attempts = attempts + 1, "lockedAt" = timezone('utc', now()), "updatedAt" = timezone('utc', now()),
      "leaseUntil" = timezone('utc', now()) + make_interval(mins => ${LEASE_MINUTES}::integer)
    WHERE id = (
      SELECT due.id FROM public."AuthOperation" due
      WHERE (due.status = 'PENDING'
          OR due.status = 'FAILED' AND due.attempts < ${TRIES}::integer AND coalesce(due."nextAttemptAt" <= timezone('utc', now()), true)
          OR due.status = 'PROCESSING' AND coalesce(due."leaseUntil" <= timezone('utc', now()), true))
        AND coalesce(due."userId" = ${userId ?? null}::uuid, true)
        AND NOT EXISTS (
          SELECT 1 FROM public."AuthOperation" earlier
          WHERE earlier."userId" = due."userId" AND earlier.status <> 'COMPLETED' AND (earlier."createdAt", earlier.id) < (due."createdAt", due.id))
      ORDER BY due."createdAt", due.id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED)
    RETURNING id, "userId"::text AS "userId", type, attempts`;
  return change;
}

/** Tells Supabase, unless the account has changed again since: then the later change does it. */
async function tell({ type, userId }: Change) {
  const kind = KINDS[type as keyof typeof KINDS];
  const account = await prisma.user.findUnique({ select: { status: true }, where: { id: userId } });
  if (!kind || account?.status !== kind.status) return;
  const supabase = createSupabaseAdminClient();
  if (!supabase) throw new Error("The login service is not set up.");
  const { error } = await supabase.auth.admin.updateUserById(userId, { ban_duration: kind.ban });
  if (error) throw error;
}

/** Works off what is due: for one person right after the decision, for everybody from the clock (jobs.ts). */
export async function updateSignIns({ deadline, userId }: { deadline: number; userId?: string }) {
  let [failed, updated] = [0, 0];
  while (Date.now() < deadline) {
    const change = await claim(userId);
    if (!change) break;
    const free = { leaseUntil: null, lockedAt: null };
    try {
      await tell(change);
      await prisma.authOperation.update({
        data: { ...free, completedAt: new Date(), lastError: null, nextAttemptAt: null, status: "COMPLETED" }, select: { id: true }, where: { id: change.id },
      });
      updated += 1;
    } catch (error) {
      const again = change.attempts < TRIES ? new Date(Date.now() + waitMinutes(change.attempts) * 60_000) : null;
      await prisma.authOperation.update({
        data: { ...free, lastError: summarizeError(error).message, nextAttemptAt: again, status: "FAILED" }, select: { id: true }, where: { id: change.id },
      });
      failed += 1;
    }
  }
  return { failed, updated };
}

const STUCK = { attempts: { gte: TRIES }, status: "FAILED" } as const;
/** How many people Supabase refused to hear about, again and again. */
export const givenUp = () => prisma.authOperation.count({ where: STUCK });

/** Who they are, for the desk. */
export async function stuckSignIns() {
  const changes = await prisma.authOperation.findMany({
    orderBy: { createdAt: "asc" }, select: { id: true, type: true, user: { select: personSelect } }, take: 5, where: STUCK,
  });
  return changes.map(({ id, type, user }) => ({ id, person: accountPerson(user), suspended: type === "BAN_USER" }));
}

/** Whether Supabase still has to hear about this person. `givenUp`: nobody tries any more. */
export async function openSignIn(userId: string) {
  const change = await prisma.authOperation.findFirst({
    orderBy: { createdAt: "desc" }, select: { attempts: true, status: true }, where: { status: { not: "COMPLETED" }, userId },
  });
  return change && { failed: change.status === "FAILED", givenUp: change.status === "FAILED" && change.attempts >= TRIES };
}

/** "Try again" on a person's page: at once, and with all its tries. */
export async function retrySignIn(userId: string) {
  await prisma.authOperation.updateMany({ data: { attempts: 0, nextAttemptAt: null, status: "PENDING" }, where: { status: "FAILED", userId } });
  return updateSignIns({ deadline: Date.now() + 10_000, userId });
}
