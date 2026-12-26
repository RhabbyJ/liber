import { z } from "zod";
import { hasSomething } from "./plain";

/** Ids the way the database makes them. Anything else cannot exist. */
export const rowId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "This is no longer available.");
export const uuid = z.uuid("This is no longer available.");
/** The name of an area in an address: "pasadena", "91104". */
export const areaSlug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);

/** Half an emoji, left over from cutting a text in the middle, makes this throw. */
function isWellFormed(value: string) {
  try {
    return encodeURIComponent(value).length >= 0;
  } catch {
    return false;
  }
}

/**
 * Plain text as people type it: trimmed, one kind of line break, no broken characters, and something to read in it.
 * `max` counts characters the way people do, so an emoji is one.
 */
export function plainText(max: number, { empty = "Write something first.", tooLong = `Keep it to ${max.toLocaleString("en-US")} characters.` } = {}) {
  return z.string({ error: empty })
    .refine((value) => isWellFormed(value) && !value.includes("\u0000"), "This text has characters that can't be saved.")
    .transform((value) => value.normalize("NFC").replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().refine(hasSomething, empty).refine((value) => [...value].length <= max, tooLong));
}

/** The same, but leaving it blank is fine: blank becomes undefined. */
export function optionalText(max: number, messages?: { tooLong?: string }) {
  return z.preprocess((value) => (typeof value === "string" && !hasSomething(value) ? undefined : value ?? undefined), plainText(max, messages).optional());
}

/** One entry per value of a list, each once, in the list's own order. A single checkbox arrives as a string. */
export function choices<const T extends readonly [string, ...string[]]>(values: T) {
  return z.preprocess(
    (value) => (value === undefined || value === "" ? [] : Array.isArray(value) ? value : [value]),
    z.array(z.enum(values)).max(100).transform((chosen) => values.filter((value) => (chosen as string[]).includes(value)) as T[number][]),
  );
}

/** One value of a list, or undefined for "no choice". */
export function choice<const T extends readonly [string, ...string[]]>(values: T, message = "Choose one of the options.") {
  return z.preprocess((value) => (value === "" ? undefined : value), z.enum(values, { error: message }).optional());
}
