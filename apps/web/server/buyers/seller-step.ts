import { prisma } from "@liber/db";
import { saysOurMistake } from "@liber/validators";
import { cache } from "react";
import { homeHref } from "../../lib/property-steps";
import { checkAhead } from "../identity/check";

/** What stands between a seller and whole buyers. */
export type SellerStep =
  /** Theirs: the first verified home opens everything. `price`: what the ID check costs, null when there is nothing to pay. */
  | { hasHome: boolean; href: string; kind: "verify"; price: string | null }
  /** Ours: a home or the account is being checked. */
  | { kind: "account" | "home" }
  | { kind: "hold"; ours: boolean; reason: string | null }
  | { kind: "rejected"; reason: string | null };

/** Null for a seller who sees them by now. Asked once for each page, however many places say it. */
export const sellerStep = cache(async (userId: string): Promise<SellerStep | null> => {
  const access = await prisma.sellerAccess.findUnique({ select: { reason: true, reviewedAt: true, status: true }, where: { userId } });
  const reason = access?.reason ?? null;
  if (access?.status === "APPROVED") return null;
  if (access?.status === "REJECTED") return { kind: "rejected", reason };
  // Taken back by mistake, it waits for us and not for them, and until then it is a hold like any other.
  if (access?.status === "SUSPENDED" || saysOurMistake(reason)) return { kind: "hold", ours: access?.status !== "SUSPENDED", reason };
  if (access?.reviewedAt) return { kind: "account" };
  const [homes, check] = await Promise.all([
    prisma.sellerProperty.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, ownershipVerificationStatus: true }, where: { archivedAt: null, ownerUserId: userId } }), checkAhead(userId),
  ]);
  if (homes.some(({ ownershipVerificationStatus: status }) => status === "PENDING")) return { kind: "home" };
  return { hasHome: homes.length > 0, href: homes.length ? homeHref(homes[0]!.id, "ownership") : "/seller/properties/new", kind: "verify", price: check?.price ?? null };
});
