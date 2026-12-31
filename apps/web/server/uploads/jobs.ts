import { prisma } from "@liber/db";
import { reportError } from "../core/report";
import type { Job } from "../jobs/job";
import { arrivalPathOf, DELETED, type Session } from "./session";
import { BUCKETS, removeAll, removeFiles } from "./storage";

const BATCH = 20;

/**
 * Files that never became a photo or a document, and deleted photos that were not brought back. The address a browser
 * got works for two hours, so nothing is removed before no more can arrive. A row is claimed for a quarter of an hour
 * (EXPIRED): when this stops half way, the next run takes it up again.
 */
async function removeAbandoned({ deadline }: { deadline: number }) {
  let removed = 0;
  let failed = 0;
  while (Date.now() < deadline && !failed) {
    const batch = await prisma.$queryRaw<Pick<Session, "bucket" | "id" | "storagePath">[]>`
      UPDATE public."UploadSession" upload SET status = 'EXPIRED', "expiresAt" = timezone('utc', now()) + interval '15 minutes'
      FROM (
        SELECT id FROM public."UploadSession"
        WHERE (status IN ('PENDING', 'REJECTED') AND "expiresAt" < timezone('utc', now()) - interval '130 minutes')
          OR (status IN ('UPLOADED', 'EXPIRED') AND "expiresAt" < timezone('utc', now()))
        ORDER BY "expiresAt" LIMIT ${BATCH} FOR NO KEY UPDATE SKIP LOCKED
      ) due
      WHERE upload.id = due.id RETURNING upload.id, upload.bucket, upload."storagePath"`;
    if (!batch.length) break;
    await prisma.propertyImage.deleteMany({ where: { id: { in: batch.map(({ id }) => id) }, propertyIdentityVersion: { gte: DELETED } } });
    const gone: string[] = [];
    await Promise.all(batch.map(async ({ bucket, id, storagePath }) => {
      try {
        await removeAll(bucket, storagePath);
        gone.push(id);
      } catch (error) {
        failed += 1;
        await reportError("An abandoned file could not be removed.", error);
      }
    }));
    await prisma.uploadSession.updateMany({ data: { status: "CLEANED" }, where: { id: { in: gone }, status: "EXPIRED" } });
    removed += gone.length;
  }
  return { failed, removed };
}

/** Rows that have done their work. A file sent a second time to an old address goes with them. */
async function forgetFinished({ deadline }: { deadline: number }) {
  let forgotten = 0;
  while (Date.now() < deadline) {
    const rows = await prisma.uploadSession.findMany({
      orderBy: { updatedAt: "asc" }, select: { id: true, purpose: true, storagePath: true }, take: 200,
      where: { status: { in: ["FINALIZED", "CLEANED"] }, updatedAt: { lt: new Date(Date.now() - 2 * 86_400_000) } },
    });
    if (!rows.length) break;
    const [photos, papers] = [rows.filter(({ purpose }) => purpose === "PROPERTY_IMAGE"), rows.filter(({ purpose }) => purpose !== "PROPERTY_IMAGE")];
    await removeFiles(BUCKETS.photo, photos.map(arrivalPathOf));
    await removeFiles(BUCKETS.document, papers.map(arrivalPathOf));
    // Not one that was thrown away in this moment: its row is all that still knows of the file.
    forgotten += (await prisma.uploadSession.deleteMany({ where: { id: { in: rows.map(({ id }) => id) }, status: { in: ["FINALIZED", "CLEANED"] } } })).count;
  }
  return { forgotten };
}

export const jobs: Job[] = [
  { every: 10, name: "Clear unfinished uploads", run: removeAbandoned },
  { every: 24 * 60, name: "Forget finished uploads", run: forgetFinished },
];
