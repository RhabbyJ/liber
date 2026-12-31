import type { Prisma } from "@liber/db";
import type { Uploaded } from "../../lib/direct-upload";
import { inTransaction, type Tx } from "../core/db";
import { holdUpload, refuseWhenConfirmed } from "./result";
import { finalize, throwAway, type Session } from "./session";

/** Makes a file that was looked into the document to decide on. An earlier one of its kind that waits for a decision makes room. */
export async function addDocument(upload: Session, file: { fileSha256: string | null; fileSizeBytes: number | null; isRendered: boolean; mimeType: string | null }): Promise<Uploaded> {
  return inTransaction(async (tx) => {
    const { done, home, session } = await holdUpload(tx, upload);
    if (done) return done;
    if (home) refuseWhenConfirmed(home);
    const { bucket, buyerProfileId, documentType, id, originalFilename, ownerUserId, ownershipEvidenceKind, propertyId, propertyIdentityVersion, storagePath } = session;
    const about = { buyerProfileId, documentType: documentType!, ownershipEvidenceKind, propertyId, propertyIdentityVersion, userId: ownerUserId };
    const waiting = { ...about, reviewStatus: "PENDING" as const };
    if (home && home.ownershipVerificationStatus !== "PENDING") await removePapers(tx, waiting);
    await tx.verificationDocument.updateMany({ data: { reviewStatus: "WITHDRAWN" }, where: waiting });
    await tx.verificationDocument.create({
      data: { ...about, ...file, id, originalFilename, storageBucket: bucket, storagePath, uploadedByUserId: ownerUserId }, select: { id: true },
    });
    await finalize(tx, id);
    return { documentId: id };
  });
}

/** Nobody has decided anything on such a paper of a home, so it can go. Any other belongs to the history of a decision. */
export const UNDECIDED_PAPER = {
  addressEvidenceDecisions: { none: {} }, documentType: "OWNERSHIP", governmentIdDecisions: { none: {} }, reviewStatus: "PENDING",
} as const satisfies Prisma.VerificationDocumentWhereInput;

/** Removes papers of a home that nobody has decided on, together with their files. Answers how many there were. */
export async function removePapers(tx: Tx, where: Prisma.VerificationDocumentWhereInput) {
  const papers = await tx.verificationDocument.findMany({
    select: { id: true, propertyId: true, propertyIdentityVersion: true, storagePath: true, userId: true }, where: { AND: [where, UNDECIDED_PAPER] },
  });
  await throwAway(tx, papers.map(({ userId, ...paper }) => ({ ...paper, ownerUserId: userId, purpose: "PROPERTY_OWNERSHIP" as const })));
  await tx.verificationDocument.deleteMany({ where: { id: { in: papers.map(({ id }) => id) } } });
  return papers.length;
}
