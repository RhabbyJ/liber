import { FILE_RULES } from "@liber/validators";
import { UploadError, withKnownType } from "./direct-upload";
import { drawPicture, openPicture, toJpeg } from "./draw-picture";

/** Up to here a photo is sent as it is: making it smaller would take longer than sending it. */
const SMALL = 1.5 * 1024 * 1024;
/** The server keeps nothing larger. */
const MOST = { height: 4_096, width: 2_048 };
const PREVIEW = 320;

/**
 * The same file for the same home always gets the same id, so whoever chooses all of them again after a break sends only those that are missing.
 * From its beginning and its size: a whole photo at a time is much for a phone, and the beginning says when it was taken.
 */
export async function photoId(file: Blob, { homeId, version }: { homeId: string; version: number }): Promise<string> {
  try {
    const known = new Blob([`${homeId} ${version} ${file.size} `, file.slice(0, 65_536)]);
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await known.arrayBuffer()), 0, 16);
    // The marks of a UUID that somebody made in a way of their own.
    bytes[6] = (bytes[6]! & 0x0f) | 0x80;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
  } catch {
    return crypto.randomUUID(); // a file that cannot be read says so itself when it is sent
  }
}

export type ReadyPhoto = {
  file: Blob;
  /** A small picture for the time until it is stored. */
  preview: string | null;
};

/**
 * Makes a large photo from a phone small enough to send quickly, and turns kinds the server cannot read into JPG where
 * this browser can (HEIC on Apple devices). What it cannot open goes as it is, and the server says what is wrong.
 */
export async function preparePhoto(chosen: File): Promise<ReadyPhoto> {
  const file = withKnownType(chosen);
  const known = (FILE_RULES.photo.types as readonly string[]).includes(file.type);
  if (!file.size) return { file, preview: null };
  const picture = await openPicture(file);
  if (!picture) {
    if (known) return { file, preview: null };
    throw new UploadError(`This kind of file can't be opened here. Use ${FILE_RULES.photo.accepted}.`, { code: "BAD_FILE" });
  }
  try {
    const preview = drawPicture(picture, PREVIEW, PREVIEW).toDataURL("image/jpeg", 0.7);
    if (known && file.size <= SMALL) return { file, preview };
    const smaller = await toJpeg(drawPicture(picture, MOST.width, MOST.height), 0.88);
    if (!smaller) return { file, preview };
    return { file: known && smaller.size >= file.size ? file : smaller, preview };
  } finally {
    picture.close();
  }
}
