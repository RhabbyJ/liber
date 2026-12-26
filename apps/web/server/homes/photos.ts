import type { SessionUser } from "../authz";
import { inTransaction, type Tx } from "../core/db";
import { conflict } from "../core/errors";
import { refuseWhenFull } from "../uploads/result";
import { DELETED, throwAway } from "../uploads/session";
import { lockHome, requireSellerWrites } from "./lock";

type Target = { homeId: string; version: number };
type SomePhotos = Target & { photoIds: string[] };

const UNDO_MS = 60 * 60_000;
const inOrder = [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }] as const;

// Like everything in change.ts these can arrive twice.

/** Puts the photos into this order. One that was added on another device meanwhile keeps its place at the end. */
export async function orderPhotos(user: SessionUser, { photoIds, ...target }: SomePhotos) {
  await change(user, target, async (tx, about) => {
    const photos = await tx.propertyImage.findMany({ orderBy: [...inOrder], select: { id: true, sortOrder: true }, where: about });
    const order = [...photoIds.filter((id) => photos.some((photo) => photo.id === id)), ...photos.map(({ id }) => id).filter((id) => !photoIds.includes(id))];
    for (const { id, sortOrder } of photos) {
      if (order.indexOf(id) !== sortOrder) await tx.propertyImage.update({ data: { sortOrder: order.indexOf(id) }, select: { id: true }, where: { id } });
    }
    return photos.some(({ id }, index) => order[index] !== id);
  });
}

export async function captionPhoto(user: SessionUser, { caption, photoId, ...target }: Target & { caption: string | null; photoId: string }) {
  await change(user, target, async (tx, about) => {
    const photo = await tx.propertyImage.findFirst({ select: { caption: true }, where: { ...about, id: photoId } });
    if (!photo) throw gone(1);
    await tx.propertyImage.update({ data: { caption }, select: { id: true }, where: { id: photoId } });
    return photo.caption !== caption;
  });
}

/**
 * Takes photos off the home. For an hour they can come back as they were: their rows stay, with a version no home ever has,
 * so nobody sees them, and their uploads say until when. After that jobs.ts removes both and the files.
 */
export async function deletePhotos(user: SessionUser, { photoIds, ...target }: SomePhotos) {
  await change(user, target, async (tx, about) => {
    const photos = await tx.propertyImage.findMany({ select: { id: true, storagePath: true }, where: { ...about, id: { in: photoIds } } });
    await tx.propertyImage.updateMany({ data: { propertyIdentityVersion: DELETED + about.propertyIdentityVersion }, where: { id: { in: photos.map(({ id }) => id) } } });
    await throwAway(tx, photos.map((photo) => ({ ...about, ...photo, ownerUserId: user.id, purpose: "PROPERTY_IMAGE" as const })), new Date(Date.now() + UNDO_MS));
    return photos.length > 0;
  });
}

export async function returnPhotos(user: SessionUser, { photoIds, ...target }: SomePhotos) {
  await change(user, target, async (tx, { propertyId, propertyIdentityVersion }) => {
    const deleted = { propertyId, propertyIdentityVersion: DELETED + propertyIdentityVersion };
    // Held still: the cleaning takes its files without holding the home.
    const kept = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM public."UploadSession" WHERE id = ANY (${photoIds}::text[]) AND "ownerUserId" = ${user.id}::uuid AND status = 'UPLOADED' AND "expiresAt" > timezone('utc', now())
      ORDER BY id FOR NO KEY UPDATE`;
    const back = await tx.propertyImage.findMany({ select: { id: true }, where: { ...deleted, id: { in: kept.map(({ id }) => id) } } });
    const there = await tx.propertyImage.findMany({ select: { id: true }, where: { propertyId, propertyIdentityVersion } });
    if (back.length + there.filter(({ id }) => photoIds.includes(id)).length < photoIds.length) throw gone(photoIds.length);
    if (!back.length) return false;
    refuseWhenFull(there.length + back.length - 1);
    const ids = { id: { in: back.map(({ id }) => id) } };
    await tx.propertyImage.updateMany({ data: { propertyIdentityVersion }, where: ids });
    await tx.uploadSession.updateMany({ data: { status: "FINALIZED" }, where: ids });
    return true;
  });
}

/** `run` answers whether buyers see something else now. */
async function change(user: SessionUser, { homeId, version }: Target, run: (tx: Tx, about: { propertyId: string; propertyIdentityVersion: number }) => Promise<boolean>) {
  requireSellerWrites(user);
  await inTransaction(async (tx) => {
    await lockHome(tx, user.id, homeId, version);
    const isNews = await run(tx, { propertyId: homeId, propertyIdentityVersion: version });
    if (isNews) await tx.sellerProperty.update({ data: { changedAt: new Date() }, select: { id: true }, where: { id: homeId } });
  });
}

const gone = (photos: number) => conflict(photos === 1 ? "This photo was deleted already." : "These photos were deleted already.");
