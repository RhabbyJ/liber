import type { Prisma } from "@liber/db";
import type { Tx } from "../core/db";
import { AppError } from "../core/errors";
import { BUCKETS } from "./storage";

/**
 * One row per file on its way in, with an id the browser chose, so asking again is always the same upload.
 *
 *   PENDING     the file may arrive until expiresAt
 *   FINALIZED   it was checked and counts: there is a photo or a document with the same id
 *   REJECTED    it was refused
 *   UPLOADED    a photo or a paper that was taken away; a photo can come back until expiresAt
 *   EXPIRED     being removed from storage (jobs.ts)
 *   CLEANED     gone
 */
export type Session = Prisma.UploadSessionGetPayload<object>;

/** A folder for a photo, a file for a document. */
export const storagePathOf = (owner: string, id: string, isPhoto: boolean) => (isPhoto ? `${owner}/${id}` : `${owner}/${id}/file`);
/** Where the browser sends it. A photo as it came from the camera never stays: only the sizes made from it do. */
export const arrivalPathOf = ({ purpose, storagePath }: Pick<Session, "purpose" | "storagePath">) => (purpose === "PROPERTY_IMAGE" ? `${storagePath}/original` : storagePath);

/** Added to the version of a photo that was deleted. No home ever gets there, so the photo shows nowhere. */
export const DELETED = 1_000_000;

/** This upload is over, whatever the reason. The browser begins a new one by itself. */
export const uploadGone = () => new AppError("UPLOAD_GONE", "This upload is no longer open. Send the file again.", { status: 410 });
/** The row is here, the file is not. The browser sends it again. */
export const fileMissing = () => new AppError("UPLOAD_MISSING", "The file didn't arrive. Try again.", { status: 409 });
/** Sending the same file again cannot help. */
export const badFile = (message: string) => new AppError("BAD_FILE", message, { status: 422 });

/** Two requests for one upload take turns: the second one finds it finished. */
export async function lockSession(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM public."UploadSession" WHERE id = ${id} FOR NO KEY UPDATE`;
  return tx.uploadSession.findUnique({ where: { id } });
}

export async function finalize(tx: Tx, id: string) {
  await tx.uploadSession.update({ data: { finalizedAt: new Date(), status: "FINALIZED", uploadedAt: new Date() }, select: { id: true }, where: { id } });
}

type Stored = Pick<Session, "id" | "ownerUserId" | "propertyId" | "propertyIdentityVersion" | "purpose" | "storagePath">;

/** Leaves files to the next cleaning (jobs.ts), or to the first one after `until`. The row of an upload is forgotten after two days, so a missing one is made anew. */
export async function throwAway(tx: Tx, files: Stored[], until = new Date()) {
  if (!files.length) return;
  const fate = { expiresAt: until, status: "UPLOADED" as const };
  await tx.uploadSession.createMany({
    data: files.map((file) => ({
      ...file, ...fate, bucket: file.purpose === "PROPERTY_IMAGE" ? BUCKETS.photo : BUCKETS.document, expectedMimeType: "application/octet-stream", expectedSizeBytes: 1,
      originalFilename: "removed",
    })),
    skipDuplicates: true,
  });
  await tx.uploadSession.updateMany({ data: fate, where: { id: { in: files.map(({ id }) => id) } } });
}
