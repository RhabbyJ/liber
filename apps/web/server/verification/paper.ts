import { Prisma } from "@liber/db";

/** What paperOf() reads. */
export const paperSelect = {
  fileRemovedAt: true, id: true, mimeType: true, originalFilename: true, rejectionReason: true, reviewedAt: true, reviewStatus: true, uploadedAt: true,
} as const satisfies Prisma.VerificationDocumentSelect;
type Row = Prisma.VerificationDocumentGetPayload<{ select: typeof paperSelect }>;

/** A private paper as its reviewers see it. */
export type Paper = {
  id: string;
  /** What the viewer can show inside the page. `GONE`: the file was deleted, see old-papers.ts. */
  kind: "FILE" | "GONE" | "PDF" | "PICTURE";
  /** The name it had on its owner's computer. */
  name: string | null;
  reason: string | null;
  sentAt: string;
  status: Row["reviewStatus"];
};

export const paperOf = ({ fileRemovedAt, id, mimeType, originalFilename, rejectionReason, reviewStatus, uploadedAt }: Row): Paper => ({
  id, kind: fileRemovedAt ? "GONE" : mimeType === "application/pdf" ? "PDF" : mimeType?.startsWith("image/") ? "PICTURE" : "FILE", name: originalFilename?.trim() || null,
  reason: rejectionReason, sentAt: uploadedAt.toISOString(), status: reviewStatus,
});

/** Of a buyer's papers of one kind only the newest counts that they have not taken back. For SQL about a row called `paper`. */
export const newestOfItsKind = Prisma.sql`NOT EXISTS (
  SELECT 1 FROM public."VerificationDocument" newer
  WHERE newer."buyerProfileId" = paper."buyerProfileId" AND newer."documentType" = paper."documentType" AND newer."reviewStatus" <> 'WITHDRAWN'
    AND (newer."uploadedAt", newer.id) > (paper."uploadedAt", paper.id))`;

/** A paper that waits for a decision, for the first time or again. */
export const UNDECIDED = { rejectionReason: null, reviewedAt: null, reviewedByUserId: null, reviewStatus: "PENDING" } as const satisfies Prisma.VerificationDocumentUncheckedUpdateManyInput;
