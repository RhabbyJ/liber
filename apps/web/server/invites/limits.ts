import { prisma, type Prisma } from "@liber/db";
import { INVITES_PER_DAY, PLAN_DAYS } from "@liber/validators";
import type { Tx } from "../core/db";
import { limitsOf } from "../plans/plans";

const DAY = 24 * 3_600_000;

/** `most` in any `days`: one for everybody, or the days of a plan. `nextAt`: only when there are none left. */
export type InvitesLeft = { days: number; left: number; most: number; nextAt: string | null };

/**
 * How many invites this seller can still send now, and when the next one is possible when there are none left. Counted
 * from the invites themselves, so a withdrawn or declined one counts too. In a plan one that nobody has answered does not.
 */
export async function invitesLeft(sellerId: string, client: Pick<Tx, "invite" | "sellerSubscription"> = prisma): Promise<InvitesLeft> {
  const within = async (days: number, most: number, where?: Prisma.InviteWhereInput): Promise<InvitesLeft> => {
    const sent = await client.invite.findMany({
      select: { acceptedAt: true, endedAt: true, expiresAt: true, sentAt: true }, where: { ...where, sellerId, sentAt: { gt: new Date(Date.now() - days * DAY) } },
    });
    // When each of them stops counting. In a plan one that still waits does so when its time is up, unless the buyer answers.
    const free = sent.map(({ acceptedAt, endedAt, expiresAt, sentAt }) => {
      const old = sentAt.getTime() + days * DAY;
      return where && !acceptedAt && !endedAt ? Math.min(old, expiresAt.getTime()) : old;
    }).filter((at) => at > Date.now()).sort((one, other) => one - other);
    const left = Math.max(0, most - free.length);
    return { days, left, most, nextAt: left ? null : new Date(free[free.length - most]!).toISOString() };
  };
  const today = await within(1, INVITES_PER_DAY);
  const { invites } = await limitsOf(client, sellerId);
  if (invites === null) return today;
  const plan = await within(PLAN_DAYS, invites, { OR: [{ endReason: null }, { endReason: { not: "EXPIRED" } }] });
  // The one that stops them, and of two the one that does for longer.
  return plan.left < today.left || (plan.left === today.left && (plan.nextAt ?? "") >= (today.nextAt ?? "")) ? plan : today;
}

/** One seller sends one invite at a time, also from two windows: otherwise both could be the last one of the day. */
export async function lockSender(tx: Tx, sellerId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`invites:${sellerId}`}, 0)) IS NULL AS locked`;
}
