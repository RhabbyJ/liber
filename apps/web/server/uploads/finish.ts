import { prisma } from "@liber/db";
import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Uploaded } from "../../lib/direct-upload";
import type { SessionUser } from "../authz";
import { inTransaction } from "../core/db";
import { requireSellerWrites } from "../homes/lock";
import { photoVariants } from "../photos/variants";
import { addDocument } from "./documents";
import { fileType } from "./inspect";
import { renderDocument } from "./render";
import { holdUpload, refuseWhenFull, savedPhoto, savedPhotoSelect, uploaded } from "./result";
import { arrivalPathOf, badFile, fileMissing, finalize, uploadGone, type Session } from "./session";
import { readFile, removeFiles, storeFile } from "./storage";

/**
 * Looks into a file that has arrived and makes it count. Asking twice is safe: whoever comes second gets the same
 * answer. `order` is the place of a photo among the others.
 */
export async function finishUpload(user: SessionUser, id: string, { order }: { order?: number } = {}): Promise<Uploaded> {
  const session = await prisma.uploadSession.findFirst({ where: { id, ownerUserId: user.id } });
  if (session?.status === "FINALIZED") return uploaded(prisma, session);
  if (session?.status !== "PENDING" || session.expiresAt.getTime() <= Date.now()) throw uploadGone();
  if (session.purpose !== "BUYER_VERIFICATION") {
    if (!session.propertyId) throw uploadGone(); // its home was deleted
    requireSellerWrites(user);
  }

  const bytes = await readFile(session.bucket, arrivalPathOf(session));
  if (!bytes) return finishedMeanwhile(session);
  if (bytes.length !== session.expectedSizeBytes) {
    await refuse(session, "Only a part of the file arrived.");
    throw uploadGone(); // the browser sends it again under a new id
  }
  return session.purpose === "PROPERTY_IMAGE" ? finishPhoto(session, bytes, order) : finishDocument(session, bytes);
}

/** The first of two requests has taken the photo away and is about to answer. */
async function finishedMeanwhile(session: Session) {
  for (let tries = 0; tries < 6; tries += 1) {
    await sleep(tries ? 500 : 0);
    const now = await prisma.uploadSession.findUnique({ select: { status: true }, where: { id: session.id } });
    if (now?.status === "FINALIZED") return uploaded(prisma, session);
  }
  throw fileMissing();
}

async function finishPhoto(session: Session, bytes: Uint8Array, order: number | undefined) {
  const type = fileType(bytes);
  if (!type?.startsWith("image/")) throw await refuse(session, "This isn't a photo. Use JPG, PNG or WebP.");
  const made = await photoVariants(bytes).catch(() => null);
  if (!made) throw await refuse(session, "This photo can't be opened. Take it again, or save it as JPG.");

  await Promise.all(made.files.map((file) => storeFile(session.bucket, `${session.storagePath}/${file.width}.webp`, file.bytes, "image/webp")));
  // Before it counts, not after: a finished photo never has its original beside it, with the place it was taken.
  await removeFiles(session.bucket, [arrivalPathOf(session)]);

  return inTransaction(async (tx) => {
    const { done, home } = await holdUpload(tx, session);
    if (done) return done;
    const about = { propertyId: home!.id, propertyIdentityVersion: home!.identityVersion };
    const { _count, _max } = await tx.propertyImage.aggregate({ _count: true, _max: { sortOrder: true }, where: about });
    refuseWhenFull(_count);
    const photo = await tx.propertyImage.create({
      data: {
        ...about, height: made.height, id: session.id, placeholder: made.placeholder, sortOrder: order ?? (_max.sortOrder ?? -1) + 1,
        storagePath: session.storagePath, width: made.width, widths: made.files.map(({ width }) => width),
      },
      select: savedPhotoSelect,
    });
    await tx.sellerProperty.update({ data: { changedAt: new Date() }, select: { id: true }, where: { id: home!.id } });
    await finalize(tx, session.id);
    return { photo: savedPhoto(photo) };
  });
}

async function finishDocument(session: Session, bytes: Uint8Array) {
  const type = fileType(bytes);
  if (!type) throw await refuse(session, "This isn't a PDF or a photo. Use PDF, JPG, PNG or WebP.");
  const made = await renderDocument(bytes, type);
  if ("problem" in made) throw await refuse(session, made.problem);
  await storeFile(session.bucket, session.storagePath, made.bytes, made.mimeType);
  // Before it counts, like the original of a photo: nobody ever opens the file that a stranger sent.
  await removeFiles(session.bucket, [arrivalPathOf(session)]);
  return addDocument(session, { fileSha256: createHash("sha256").update(made.bytes).digest("hex"), fileSizeBytes: made.bytes.length, isRendered: true, mimeType: made.mimeType });
}

/** Notes why a file does not count and takes it away at once. Should that fail, the next cleaning does it (jobs.ts). */
async function refuse(session: Session, reason: string) {
  const { count } = await prisma.uploadSession.updateMany({ data: { rejectionReason: reason, status: "REJECTED" }, where: { id: session.id, status: "PENDING" } });
  if (count) await removeFiles(session.bucket, [arrivalPathOf(session)]).catch(() => undefined);
  return badFile(reason);
}
