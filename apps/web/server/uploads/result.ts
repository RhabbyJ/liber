import type { Prisma } from "@liber/db";
import { MAX_PHOTOS } from "@liber/validators";
import type { SavedPhoto, Uploaded } from "../../lib/direct-upload";
import type { Tx } from "../core/db";
import { conflict } from "../core/errors";
import { photoFacts } from "../homes/facts";
import { lockHome, refuseWhenMoved } from "../homes/lock";
import { lockSession, uploadGone, type Session } from "./session";

export const savedPhotoSelect = {
  caption: true, height: true, id: true, placeholder: true, sortOrder: true, width: true, widths: true,
} as const satisfies Prisma.PropertyImageSelect;

export const savedPhoto = ({ sortOrder, ...photo }: Prisma.PropertyImageGetPayload<{ select: typeof savedPhotoSelect }>): SavedPhoto =>
  ({ ...photoFacts(photo), order: sortOrder });

/** What came of a finished upload, for a browser that missed the answer. */
export async function uploaded(client: Pick<Tx, "propertyImage">, { id, purpose }: Pick<Session, "id" | "purpose">): Promise<Uploaded> {
  if (purpose !== "PROPERTY_IMAGE") return { documentId: id };
  const photo = await client.propertyImage.findUnique({ select: savedPhotoSelect, where: { id } });
  if (!photo) throw uploadGone();
  return { photo: savedPhoto(photo) };
}

/**
 * Holds what an upload belongs to, and then the upload itself. `done` is the answer of an earlier request. While the file was
 * on its way the address can have been written right, so what counts is the version that the upload has by now.
 */
export async function holdUpload(tx: Tx, { buyerProfileId, id, ownerUserId, propertyId }: Session) {
  const home = propertyId ? await lockHome(tx, ownerUserId, propertyId) : null;
  // Two files for one badge are decided one after the other, too.
  if (!home) await tx.$queryRaw`SELECT 1 FROM public."BuyerProfile" WHERE id = ${buyerProfileId} FOR NO KEY UPDATE`;
  const session = await lockSession(tx, id);
  if (session?.status === "FINALIZED") return { done: await uploaded(tx, session) };
  if (session?.status !== "PENDING") throw uploadGone();
  if (home) refuseWhenMoved(home, session.propertyIdentityVersion!);
  return { done: null, home, session };
}

/** An approval rests on the documents a reviewer saw. Nothing is added to them afterwards. */
export function refuseWhenConfirmed(home: { ownershipVerificationStatus: string }) {
  if (home.ownershipVerificationStatus === "APPROVED") throw conflict("Your ownership of this home is already confirmed. Nothing else is needed.");
}

export function refuseWhenFull(photos: number) {
  if (photos >= MAX_PHOTOS) throw conflict(`A home can have ${MAX_PHOTOS} photos. Delete one to add another.`);
}
