import { prisma, Prisma } from "@liber/db";
import { CLOSED } from "../account/door";

/** The names with an underscore are from before 2026-12. */
const SUSPENDED = Prisma.sql`entry.action IN ('person.suspended', 'seller.suspended', 'suspend_user') OR entry.action = 'seller_access_review' AND entry.metadata->>'status' = 'SUSPENDED'`;

export type Known = {
  /** Of these reports, how many nobody has decided yet. */
  open: number;
  /** About them, without those that were dismissed. */
  reports: number;
  /** The account or the seller access, and not only now: what is shut at the moment stands on the page itself. */
  suspendedBefore: boolean;
};

/**
 * What speaks against somebody, for the admin who is about to decide something of theirs. Admins read nothing here about
 * themselves: they would learn that somebody has reported them. In words: knownText().
 */
export async function knownAbout(userId: string, adminId: string): Promise<Known> {
  if (userId === adminId) return { open: 0, reports: 0, suspendedBefore: false };
  const [{ before, open, reports }] = await prisma.$queryRaw<[{ before: number; open: number; reports: number }]>`
    SELECT
      (SELECT count(*)::integer FROM public."AdminAuditLog" entry WHERE entry."targetType" = 'user' AND entry."targetId" = ${userId} AND (${SUSPENDED}))
        - (SELECT count(*)::integer FROM public."User" WHERE id = ${userId}::uuid AND status = 'SUSPENDED' AND "suspendedReason" IS DISTINCT FROM ${CLOSED})
        - (SELECT count(*)::integer FROM public."SellerAccess" WHERE "userId" = ${userId}::uuid AND status = 'SUSPENDED') AS before,
      (SELECT count(*)::integer FROM public."MessageReport" WHERE "reportedUserId" = ${userId}::uuid AND status <> 'DISMISSED') AS reports,
      (SELECT count(*)::integer FROM public."MessageReport" WHERE "reportedUserId" = ${userId}::uuid AND status NOT IN ('ACTIONED', 'DISMISSED')) AS open`;
  return { open, reports, suspendedBefore: before > 0 };
}
