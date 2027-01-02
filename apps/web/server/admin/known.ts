import { prisma, Prisma } from "@liber/db";
import { BADGES, labelOf } from "@liber/validators";
import { countOf, inSentence } from "../../lib/format";
import { badgeUntil } from "../../lib/home-text";
import { CLOSED } from "../account/door";
import { mayBeBack } from "../identity/same-name";
import { testingMode } from "../testing-mode";
import { idCheckOf } from "./id-check";

/**
 * What LiberDoor has checked about somebody and seen of them, a line each, for an admin who wonders whether they are real:
 * "ID check: Verified until Mar 31, 2027", "Pre-approved until Mar 15, 2027", "3 invites, 1 answered".
 */
export async function factsAbout(userId: string, side: "Buyer" | "Seller"): Promise<string[]> {
  const [idCheck, badges, [counts]] = await Promise.all([
    idCheckOf(userId),
    side === "Buyer" ? prisma.buyerBadge.findMany({
      orderBy: { badgeType: "asc" }, select: { badgeType: true, expiresAt: true },
      where: { buyerProfile: { userId }, status: "ACTIVE", ...(testingMode() ? {} : { isTest: false }), OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    }) : [],
    prisma.$queryRaw<[{ answered: number; homes: number; invites: number }]>`
      SELECT count(*)::integer AS invites, count(*) FILTER (WHERE invite."acceptedAt" IS NOT NULL OR invite."endReason" = 'DECLINED')::integer AS answered,
        (SELECT count(*)::integer FROM public."SellerProperty" WHERE "ownerUserId" = ${userId}::uuid AND "ownershipVerificationStatus" = 'APPROVED') AS homes
      FROM public."Invite" invite JOIN public."BuyerProfile" buyer ON buyer.id = invite."buyerProfileId"
      WHERE ${side === "Buyer" ? Prisma.sql`buyer."userId"` : Prisma.sql`invite."sellerId"`} = ${userId}::uuid`,
  ]);
  return [
    ...idCheck ? [`ID check: ${inSentence(idCheck.text)}`] : [],
    // What an ID check gave says the same as the line above.
    ...badges.filter(({ badgeType }) => !idCheck || badgeType !== "VERIFIED_IDENTITY").map(({ badgeType, expiresAt }) => [labelOf(BADGES, badgeType), badgeUntil(expiresAt?.toISOString() ?? null).replace(/^U/, "u")].filter(Boolean).join(" ")),
    ...side === "Seller" ? [counts.homes ? countOf(counts.homes, "verified home") : "No verified home"] : [],
    `${countOf(counts.invites, "invite")} ${side === "Buyer" ? "received" : "sent"}${counts.invites ? `, ${counts.answered} answered` : ""}`,
  ];
}

/** The names with an underscore are from before 2026-12. */
const SUSPENDED = Prisma.sql`entry.action IN ('person.suspended', 'seller.suspended', 'suspend_user') OR entry.action = 'seller_access_review' AND entry.metadata->>'status' = 'SUSPENDED'`;

export type Known = {
  /** Of these reports, how many nobody has decided yet. */
  open: number;
  /** About them, without those that were dismissed. */
  reports: number;
  /** Somebody of this name was shut out, or refused, with another account. */
  sameName: boolean;
  /** The account or the seller access, and not only now: what is shut at the moment stands on the page itself. */
  suspendedBefore: boolean;
};

/**
 * What speaks against somebody, for the admin who is about to decide something of theirs. Admins read nothing here about
 * themselves: they would learn that somebody has reported them. In words: knownText().
 */
export async function knownAbout(userId: string, adminId: string): Promise<Known> {
  if (userId === adminId) return { open: 0, reports: 0, sameName: false, suspendedBefore: false };
  const sameName = await mayBeBack(prisma, userId);
  const [{ before, open, reports }] = await prisma.$queryRaw<[{ before: number; open: number; reports: number }]>`
    SELECT
      (SELECT count(*)::integer FROM public."AdminAuditLog" entry WHERE entry."targetType" = 'user' AND entry."targetId" = ${userId} AND (${SUSPENDED}))
        - (SELECT count(*)::integer FROM public."User" WHERE id = ${userId}::uuid AND status = 'SUSPENDED' AND "suspendedReason" IS DISTINCT FROM ${CLOSED})
        - (SELECT count(*)::integer FROM public."SellerAccess" WHERE "userId" = ${userId}::uuid AND status = 'SUSPENDED') AS before,
      (SELECT count(*)::integer FROM public."MessageReport" WHERE "reportedUserId" = ${userId}::uuid AND status <> 'DISMISSED') AS reports,
      (SELECT count(*)::integer FROM public."MessageReport" WHERE "reportedUserId" = ${userId}::uuid AND status NOT IN ('ACTIONED', 'DISMISSED')) AS open`;
  return { open, reports, sameName, suspendedBefore: before > 0 };
}
