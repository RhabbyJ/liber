import { prisma, type Prisma } from "@liber/db";
import { BUYER_DOCUMENTS, type Badge, type Financing } from "@liber/validators";
import { isCovered } from "../../lib/badge-review";
import { isRunning } from "../buyers/facts";
import { numberOf } from "../homes/facts";

/** A document that is not behind a badge: it waits for the team, or they turned it down. */
export type Paper = { id: string; name: string | null; reason: string | null; sentAt: string; state: "REJECTED" | "REVIEW" };

/** Where a buyer stands with one badge: always exactly one state, so there is exactly one next step. */
export type Standing = { type: Badge } & (
  | { state: "NONE" }
  | Paper
  | { at: string; reason: string | null; state: "ENDED" }
  | {
    /** The highest price its paper is enough for. */
    covers: number | null;
    /** What it rests on, unless there is nothing: a test, or a badge from long ago. */
    document: Pick<Paper, "id" | "name"> | null;
    isTest: boolean;
    /** A newer document. The badge counts until that one is approved. */
    next: Paper | null;
    /** The team's reminder has gone out. */
    soon: boolean;
    state: "VERIFIED";
    until: string | null;
    /** The buyer's highest price, when the paper is not enough for it: then no seller sees the badge. */
    wants: number | null;
  }
);

const SOON_MS = 14 * 86_400_000;

/** The badges in the order that fits how somebody pays. */
const inOrderFor = (financing: Financing | null): Badge[] =>
  financing === "CASH" ? ["VERIFIED_FUNDS", "VERIFIED_IDENTITY", "PRE_APPROVED"] : ["PRE_APPROVED", "VERIFIED_FUNDS", "VERIFIED_IDENTITY"];

const paperSelect = { documentType: true, id: true, originalFilename: true, rejectionReason: true, reviewStatus: true, uploadedAt: true } as const satisfies Prisma.VerificationDocumentSelect;
const badgeSelect = {
  badgeType: true, coversBudget: true, endedAt: true, endedReason: true, evidenceDocument: { select: { id: true, originalFilename: true, reviewStatus: true } }, expiresAt: true, isTest: true, status: true,
} as const satisfies Prisma.BuyerBadgeSelect;
type PaperRow = Prisma.VerificationDocumentGetPayload<{ select: typeof paperSelect }>;
type BadgeRow = Prisma.BuyerBadgeGetPayload<{ select: typeof badgeSelect }>;

export async function verification(userId: string, buyerProfileId: string, financing: Financing | null): Promise<Standing[]> {
  const [papers, badges, profile] = await Promise.all([
    prisma.verificationDocument.findMany({
      distinct: ["documentType"], orderBy: [{ documentType: "asc" }, { uploadedAt: "desc" }, { id: "desc" }], select: paperSelect, where: { buyerProfileId, propertyId: null, userId },
    }),
    prisma.buyerBadge.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: badgeSelect, where: { buyerProfileId } }),
    prisma.buyerProfile.findUnique({ select: { budgetMax: true }, where: { id: buyerProfileId } }),
  ]);
  return inOrderFor(financing).map((type) => {
    const proof = BUYER_DOCUMENTS.find(({ badge }) => badge === type)?.value;
    return { type, ...standing(badges.filter(({ badgeType }) => badgeType === type), papers.find(({ documentType }) => documentType === proof), numberOf(profile?.budgetMax ?? null)) };
  });
}

/** `badges` and `paper`: the newest first, and the newest of all documents, whatever became of it. */
function standing(badges: BadgeRow[], paper: PaperRow | undefined, budget: number | null, now = new Date()) {
  const active = badges.find((badge) => badge.status === "ACTIVE" && isRunning(badge, now));
  const undecided = paper && paperOf(paper);
  if (active) {
    const { evidenceDocument, expiresAt, isTest } = active;
    const covers = numberOf(active.coversBudget);
    return {
      covers, wants: isCovered(covers, budget) ? null : budget,
      document: evidenceDocument && { id: evidenceDocument.id, name: evidenceDocument.originalFilename }, isTest, next: undecided && undecided.id !== evidenceDocument?.id ? undecided : null,
      soon: !isTest && expiresAt !== null && expiresAt.getTime() - now.getTime() < SOON_MS, state: "VERIFIED" as const, until: expiresAt?.toISOString() ?? null,
    };
  }
  if (undecided) return undecided;
  const last = badges.find(({ isTest }) => !isTest);
  const at = last?.endedAt ?? last?.expiresAt;
  // Whoever took the document back knows why there is no badge any more, and an older one says nothing about that.
  if (!at || last!.evidenceDocument?.reviewStatus === "WITHDRAWN") return { state: "NONE" as const };
  return { at: at.toISOString(), reason: last!.endedReason, state: "ENDED" as const };
}

function paperOf({ id, originalFilename, rejectionReason, reviewStatus, uploadedAt }: PaperRow): Paper | undefined {
  if (reviewStatus !== "PENDING" && reviewStatus !== "REJECTED") return undefined;
  const rejected = reviewStatus === "REJECTED";
  return { id, name: originalFilename, reason: rejected ? rejectionReason : null, sentAt: uploadedAt.toISOString(), state: rejected ? "REJECTED" : "REVIEW" };
}
