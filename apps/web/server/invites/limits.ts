import { prisma } from "@liber/db";
import { INVITES_PER_DAY } from "@liber/validators";
import type { Tx } from "../core/db";

const DAY = 24 * 3_600_000;

export type InvitesLeft = { left: number; /** Only when there are none left. */ nextAt: string | null };

/**
 * How many invites this seller can still send now, and when the next one is possible when there are none left. Counted
 * from the invites themselves, so a withdrawn or declined one counts too.
 */
export async function invitesLeft(sellerId: string, client: Pick<typeof prisma, "invite"> = prisma): Promise<InvitesLeft> {
  const sent = await client.invite.findMany({
    orderBy: { sentAt: "desc" }, select: { sentAt: true }, take: INVITES_PER_DAY, where: { sellerId, sentAt: { gt: new Date(Date.now() - DAY) } },
  });
  const left = INVITES_PER_DAY - sent.length;
  return { left, nextAt: left ? null : new Date(sent.at(-1)!.sentAt.getTime() + DAY).toISOString() };
}

/** One seller sends one invite at a time, also from two windows: otherwise both could be the last one of the day. */
export async function lockSender(tx: Tx, sellerId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`invites:${sellerId}`}, 0)) IS NULL AS locked`;
}
