import { prisma, Prisma } from "@liber/db";
import type { Person } from "../../lib/person";
import { seesBuyers, type SessionUser } from "../authz";
import { notFound } from "../core/errors";
import { dealsOf } from "../deals/deals";
import { personSelect, publicPerson } from "../people";

export type BlockTarget = { buyerProfileId: string } | { conversationId: string } | { inviteId: string };

/** Who is meant. Somebody the viewer has no business with is "not found", exactly like nobody. */
export async function personBehind(viewer: SessionUser, target: BlockTarget) {
  let id: string | undefined;
  if ("buyerProfileId" in target) {
    if (!seesBuyers(viewer)) throw notFound();
    // Whoever was blocked by this buyer gets the answer they would get about somebody who has paused.
    const [found] = await prisma.$queryRaw<{ id: string }[]>`
      SELECT user_id::text AS id FROM app_private.listed_buyers WHERE profile_id = ${target.buyerProfileId} AND user_id <> ${viewer.id}::uuid
        AND NOT EXISTS (SELECT 1 FROM public."UserBlock" WHERE "blockerUserId" = user_id AND "blockedUserId" = ${viewer.id}::uuid)`;
    id = found?.id;
  } else {
    const [deal] = await dealsOf(prisma, viewer.id, "inviteId" in target ? { inviteIds: [target.inviteId] } : { conversationIds: [target.conversationId] });
    id = deal?.otherId;
  }
  const person = id && await prisma.user.findUnique({ select: personSelect, where: { id } });
  if (!person) throw notFound();
  return { id: person.id, name: publicPerson(person).name };
}

export async function blockedPeople(userId: string): Promise<{ person: Person; since: string }[]> {
  const blocks = await prisma.userBlock.findMany({
    orderBy: { createdAt: "desc" }, select: { blocked: { select: personSelect }, createdAt: true }, where: { blockerUserId: userId },
  });
  return blocks.map(({ blocked, createdAt }) => ({ person: publicPerson(blocked), since: createdAt.toISOString() }));
}

/** Neither of the two sees the other in lists: SQL for a WHERE clause, both arguments are uuid expressions. */
export function notBlocked(one: Prisma.Sql, other: Prisma.Sql) {
  return Prisma.sql`NOT EXISTS (
    SELECT 1 FROM public."UserBlock" block
    WHERE (block."blockerUserId" = ${one} AND block."blockedUserId" = ${other}) OR (block."blockerUserId" = ${other} AND block."blockedUserId" = ${one}))`;
}
