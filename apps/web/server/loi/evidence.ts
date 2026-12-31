import type { prisma } from "@liber/db";
import type { LoiTerms } from "@liber/validators";
import type { BuyerBadge } from "../../lib/buyer-facts";
import { date, money } from "../../lib/format";
import type { LetterState } from "../../components/loi/types";
import { activeBadges, isRunning } from "../buyers/facts";
import { AppError } from "../core/errors";
import { numberOf } from "../homes/facts";

/** Whether a buyer can submit or agree to a letter that is paid with a loan, and in one sentence why, or why not. Nobody but the buyer learns it. */
export type Evidence = { ready: boolean; words: string };
/** Where a buyer's proof of funds stands, and the highest price it is enough for. For cash it is offered, never asked for. */
export type Funds = { covers: number | null; state: "CHECKED" | "MISSING" | "WAITING" };
type Reader = Pick<typeof prisma, "buyerProfile">;

/** What LiberDoor has checked about a buyer, next to these terms. A pre-approval is for a loan from a lender and says nothing about cash. */
export const badgesFor = (terms: Pick<LoiTerms, "financing" | "price"> | undefined, badges: Parameters<typeof activeBadges>[0]) =>
  (terms ? activeBadges(badges, terms.price && terms.price / 100).filter(({ type }) => type !== "PRE_APPROVED" || terms.financing.type === "LOAN") : []);

/** What a seller should not take for granted while it still counts: LiberDoor has seen nothing that covers the money these terms are paid with. `badges` as badgesFor() leaves them. */
export function unprovenIn(state: LetterState, terms: Pick<LoiTerms, "financing"> | undefined, badges: { type: BuyerBadge["type"] }[]) {
  if (state !== "mine" && state !== "theirs" && state !== "aligned") return null;
  const has = (type: BuyerBadge["type"]) => badges.some((badge) => badge.type === type);
  if (terms?.financing.type === "CASH") return has("VERIFIED_FUNDS") ? null : "No proof of funds checked";
  return terms?.financing.type !== "LOAN" || has("PRE_APPROVED") ? null : "Pre-approval not checked yet";
}

const BADGES = { PRE_APPROVAL: "PRE_APPROVED", VERIFIED_FUNDS: "VERIFIED_FUNDS" } as const;

/** The badge that counts now, whether a paper for it waits for its review, and what became of the newest of both. */
async function proofOf(client: Reader, buyerId: string, documentType: keyof typeof BADGES) {
  const profile = await client.buyerProfile.findUnique({
    select: {
      badges: { orderBy: { createdAt: "desc" }, select: { coversBudget: true, expiresAt: true, isTest: true, status: true }, where: { badgeType: BADGES[documentType] } },
      documents: { orderBy: [{ uploadedAt: "desc" }, { id: "desc" }], select: { reviewStatus: true }, where: { documentType } },
    },
    where: { userId: buyerId },
  });
  const badges = profile?.badges ?? [];
  const papers = profile?.documents ?? [];
  const counts = badges.find((badge) => badge.status === "ACTIVE" && isRunning(badge));
  return { badge: badges[0]?.status, counts, covers: numberOf(counts?.coversBudget ?? null), paper: papers[0]?.reviewStatus, waits: papers.some(({ reviewStatus }) => reviewStatus === "PENDING") };
}

/**
 * A loan needs a pre-approval: the badge on the profile, or a lender's letter that waits for its review. Whatever the
 * price is, because a larger down payment can carry a higher one. The seller only sees a badge that covers it.
 */
export async function preApprovalOf(client: Reader, buyerId: string): Promise<Evidence> {
  const { badge, counts, covers, paper, waits } = await proofOf(client, buyerId, "PRE_APPROVAL");
  if (counts) {
    const says = [covers === null ? "" : `covers homes up to ${money(covers)}`, counts.expiresAt ? `counts until ${date(counts.expiresAt)}` : ""].filter(Boolean).join(" and ");
    return { ready: true, words: `Your pre-approval ${says || "is on your profile"}.` };
  }
  if (waits) return { ready: true, words: "Your pre-approval letter is waiting for review. That is enough for now." };
  return { ready: false, words: missing(paper, badge) };
}

export async function fundsOf(client: Reader, buyerId: string): Promise<Funds> {
  const { counts, covers, waits } = await proofOf(client, buyerId, "VERIFIED_FUNDS");
  if (waits && covers === null && !counts) return { covers: null, state: "WAITING" };
  if (counts) return { covers, state: "CHECKED" };
  return { covers: null, state: "MISSING" };
}

function missing(paper: "APPROVED" | "PENDING" | "REJECTED" | "WITHDRAWN" | undefined, badge: "ACTIVE" | "EXPIRED" | "REVOKED" | undefined) {
  if (paper === "REJECTED") return "Your pre-approval letter was not approved. To pay with a loan, upload a current one.";
  if (paper === "WITHDRAWN") return "You withdrew your pre-approval letter. To pay with a loan, upload a current one.";
  // Its badge has ended by itself or was taken away.
  if (paper || badge) return `Your pre-approval ${badge === "REVOKED" ? "no longer counts" : "has expired"}. To pay with a loan, upload a current one.`;
  return "To pay with a loan, upload the pre-approval letter from your lender.";
}

/** For a buyer who submits these terms, or agrees to them. */
export async function requirePreApproval(client: Reader, buyerId: string, { financing }: Pick<LoiTerms, "financing">) {
  if (financing.type !== "LOAN") return;
  const { ready, words } = await preApprovalOf(client, buyerId);
  if (!ready) throw new AppError("PRE_APPROVAL_MISSING", words, { status: 409 });
}
