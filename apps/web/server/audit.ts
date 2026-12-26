import type { Prisma } from "@liber/db";
import type { Tx } from "./core/db";

/**
 * What an admin decided, or a security event worth keeping. Not a log of ordinary use, and nothing reads it to decide
 * anything: the facts live in their own tables. One exception: admin/test-admins.ts, for a role that does not say where it
 * came from. `details` holds ids and codes, never message text or document contents.
 */
export async function audit(tx: Pick<Tx, "adminAuditLog">, { action, actorId, details, target }: {
  /** "document.approved", "seller.suspended" */
  action: string;
  actorId: string | null;
  details?: Prisma.InputJsonObject;
  target: { id: string; type: string };
}) {
  await tx.adminAuditLog.create({
    data: { action, actorUserId: actorId, metadata: details, targetId: target.id, targetType: target.type },
    select: { id: true },
  });
}
