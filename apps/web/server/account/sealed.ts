import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { pepper } from "../core/pepper";

const CIPHER = "aes-256-gcm";
const [IV, TAG] = [12, 16];

/**
 * A note to ourselves that somebody's browser keeps, in a cookie or in a form. They can neither read nor change it, and
 * a note made for one purpose is worth nothing for another.
 */
export function seal(purpose: string, note: object, seconds: number) {
  const iv = randomBytes(IV);
  const cipher = createCipheriv(CIPHER, key(`seal:${purpose}`), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify({ note, until: Date.now() + seconds * 1_000 })), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** Null when it is too old, was made for something else, or never came from us. */
export function unseal<T extends object>(purpose: string, value: string | undefined): T | null {
  const bytes = Buffer.from(value ?? "", "base64url");
  if (bytes.length <= IV + TAG) return null;
  const decipher = createDecipheriv(CIPHER, key(`seal:${purpose}`), bytes.subarray(0, IV)).setAuthTag(bytes.subarray(IV, IV + TAG));
  let text: string;
  try {
    text = Buffer.concat([decipher.update(bytes.subarray(IV + TAG)), decipher.final()]).toString();
  } catch {
    return null;
  }
  const { note, until } = JSON.parse(text) as { note: T; until: number };
  return until > Date.now() ? note : null;
}

/** A fingerprint that means nothing to anybody without the server's secret. */
export const sign = (purpose: string, text: string) => key(`${purpose}:${text}`).toString("base64url");

const key = (name: string) => createHmac("sha256", pepper()).update(`liber-account:${name}`).digest();
