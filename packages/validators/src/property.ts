import { z } from "zod";
import { HOME_CONDITIONS, HOME_FEATURES, HOME_TYPES, LIMITS, valuesOf } from "./catalog";
import { optionalMoney, optionalNumber } from "./numbers";
import { emptied, LOT_UNITS, LOWEST_PRICE, readLot, SMALLEST_HOME, splitUnit, withWholeNumber } from "./property-rules";
import { CAPTION_MAX, DESCRIPTION_MAX, homeTextProblem } from "./property-text";
import { choice, choices, optionalText, plainText, rowId } from "./text";
import { MAX_PHOTOS } from "./upload-rules";

export * from "./property-rules";
export * from "./property-text";

// A seller's home, in the parts that are saved one by one. What was left blank becomes null: it has to replace what was
// there before.

/** Which home, and the version of its address the person was looking at. */
const target = { homeId: rowId, version: z.coerce.number().int().min(1) };

const homeType = z.enum(valuesOf(HOME_TYPES), { error: "Choose the type of home." });

const address = {
  city: optionalText(60).refine((city) => !city || /^(?=.*\p{L}{2})[^\d,;]+$/u.test(city), "Enter the city."),
  street: plainText(120, { empty: "Enter the street address." })
    .refine((street) => /^\d.*\s\S*\p{L}/u.test(street), "Start with the house number, like 1200 Oak St."),
  unit: optionalText(20),
  zip: z.string({ error: "Enter the ZIP code." }).trim().min(1, "Enter the ZIP code.").regex(/^\d{5}(?:-\d{4})?$/, "Enter a ZIP code with 5 digits.").transform((zip) => zip.slice(0, 5)),
};
type Address = { city?: string; street: string; unit?: string; zip: string };
const tidyAddress = <T extends Address>(typed: T) => ({ ...typed, ...splitUnit(withWholeNumber(typed.street.replace(/\s+/g, " ")), typed.unit ?? null), city: typed.city ?? null });

/** `next`: where the person came from and wants to go on afterwards. Whoever uses it checks it. */
export const newHome = z.object({ ...address, next: z.string().max(500).optional(), type: homeType }).transform(tidyAddress);
/** The answer to "this ends 2 chats", with exactly what was asked. It names people, so it can be long. */
const agreed = z.string().max(50_000).optional();
/** `other`: it is not the same home written right, but another one. */
export const newAddress = z.object({
  ...target, ...address, agreed, other: choice(["no", "yes"]).transform((answer) => answer === "yes"),
}).transform(tidyAddress);

const lot = z.object({ text: z.string().max(40).default(""), unit: choice(valuesOf(LOT_UNITS)) }).transform(({ text, unit }, context) => {
  const feet = readLot(text, unit ?? "sqft");
  if (feet === null || (feet >= SMALLEST_HOME && feet <= LIMITS.lot)) return feet;
  context.addIssue({
    code: "custom",
    message: feet > LIMITS.lot ? "This lot is too large. Check the unit." : feet > 0 ? "This lot is too small. Check the unit." : `Enter a number, like ${unit === "acres" ? "0.25" : "7,500"}.`,
  });
  return z.NEVER;
});

const orNull = <T>(value: T | undefined) => value ?? null;
/** Nothing is that small, so 0 means "I don't know". */
const aboveZero = (value: number | undefined) => value || null;

const facts = {
  bathrooms: optionalNumber({ like: "2.5", max: LIMITS.baths, step: 0.5 }).transform(orNull),
  bedrooms: optionalNumber({ like: "3", max: LIMITS.beds }).transform(orNull),
  condition: choice(valuesOf(HOME_CONDITIONS)).transform(orNull),
  features: choices(valuesOf(HOME_FEATURES)),
  hoaMonthly: optionalMoney({ like: "350", max: LIMITS.hoa }).transform(orNull),
  lotSize: lot,
  parkingSpaces: optionalNumber({ like: "2", max: LIMITS.parking }).transform(orNull),
  propertyType: homeType,
  squareFeet: optionalNumber({ like: "1,850", max: LIMITS.feet }).transform(aboveZero)
    .refine((feet) => feet === null || feet >= SMALLEST_HOME, "Enter the full size, like 1,850."),
  stories: optionalNumber({ like: "2", max: LIMITS.stories }).transform(aboveZero),
  /** A home still being built is finished next year at the latest. */
  yearBuilt: optionalNumber({ like: "1954", max: new Date().getFullYear() + 1, min: LIMITS.year.min }).transform(orNull),
};

/** The box for the lot and the unit beside it are one answer, checked together with all the others. */
const withLot = ({ lotSize, lotUnit, ...others }: Record<string, unknown>) => ({ ...others, lotSize: { text: lotSize, unit: lotUnit } });
export const homeDetails = z.preprocess(
  (typed) => (typed && typeof typed === "object" ? withLot({ ...typed }) : typed),
  z.object({
    ...target, ...facts,
    /** What the boxes held before, see `heldBefore`. */
    was: z.string().max(10_000).optional().transform(heldBefore),
  }),
).transform((home) => ({ ...home, ...emptied(home.propertyType) }));
export type HomeDetails = z.output<typeof homeDetails>;

const pairs = z.array(z.tuple([z.string(), z.string()]));
function boxesIn(text: string | undefined): z.output<typeof pairs> {
  try { return pairs.parse(JSON.parse(text || "[]")); } catch { return []; }
}

/**
 * The facts that somebody's boxes held before they changed something: name and value of each, as JSON. One that is missing,
 * or could not be saved today, counts as changed.
 */
function heldBefore(text: string | undefined): Record<string, unknown> {
  const boxes = boxesIn(text);
  if (!boxes.length) return {};
  const values = withLot({ ...Object.fromEntries(boxes), features: boxes.filter(([name]) => name === "features").map(([, value]) => value) });
  return Object.fromEntries(Object.entries(facts).flatMap(([name, fact]) => {
    const { data, success } = fact.safeParse(values[name as keyof typeof values]);
    return success ? [[name, data]] : [];
  }));
}

export const homePrice = z.object({
  ...target,
  price: optionalMoney({ max: LIMITS.price }).transform(aboveZero).refine((price) => price === null || price >= LOWEST_PRICE, "Enter the full price, like 925,000."),
});

const textForBuyers = (most: number) => optionalText(most).superRefine((text, context) => {
  const message = homeTextProblem(text ?? "", most);
  if (message) context.addIssue({ code: "custom", message });
});
/** A text the way it is saved, without asking whether it still may be. */
export const tidyText = (text: string | null) => optionalText(20_000).safeParse(text).data ?? null;
export const homeDescription = z.object({
  ...target,
  description: textForBuyers(DESCRIPTION_MAX).transform(orNull),
  /** What the box held before, see `heldBefore`. Undefined when that is not known. */
  was: z.string().max(20_000).optional().catch(undefined).transform((text) => {
    const box = boxesIn(text).find(([name]) => name === "description");
    return box && tidyText(box[1]);
  }),
});

/** Some photos of a home. As an order these are all of them, and the first one is the cover. */
export const homePhotos = z.object({ ...target, photoIds: z.array(rowId).min(1).max(MAX_PHOTOS).transform((ids) => [...new Set(ids)]) });
export const photoCaption = z.object({
  ...target, caption: textForBuyers(CAPTION_MAX).transform((caption) => caption?.replace(/\s+/g, " ") ?? null), photoId: rowId,
});

export const homeTarget = z.object(target);
/** `statement` is the seller's word. What else is missing is said together with it. */
export const homeOwnership = z.object({ ...target, statement: choice(["yes"]) });
export const homePaper = z.object({ ...target, documentId: rowId });
export const homeArchive = z.object({ agreed, homeId: rowId });
/** A home in the archive, to bring back or to delete for good. */
export const archivedHome = z.object({ homeId: rowId });
