import type { HomeFeature, HomeType } from "./catalog";

// What a home can have, for the form in the browser and for the check on the server. Plain functions, so the browser
// needs no zod for them.

/** No home costs less. A smaller number is "925" meant as 925,000. */
export const LOWEST_PRICE = 10_000;
/** Nobody lives in less, in square feet, and no lot is smaller. A smaller number is a slip: "5" for a lot meant acres. */
export const SMALLEST_HOME = 100;
/** The most homes one seller can have at a time, not counting archived ones. */
export const MAX_HOMES = 50;
export const SQFT_PER_ACRE = 43_560;
export const LOT_UNITS = [{ label: "sqft", value: "sqft" }, { label: "acres", value: "acres" }] as const;
type LotUnit = (typeof LOT_UNITS)[number]["value"];

/** What there is to say about this type of home: land has no rooms, a condo no lot of its own. */
export const describes = (type: HomeType) => ({ lot: type !== "CONDO", rooms: type !== "LAND" });

/** The facts this type of home cannot have, emptied: what was typed for a house says nothing once it is land. */
export function emptied(type: HomeType) {
  const { lot, rooms } = describes(type);
  const none: HomeFeature[] = [];
  return {
    ...(!lot && { lotSize: null }),
    ...(!rooms && { bathrooms: null, bedrooms: null, condition: null, features: none, parkingSpaces: null, squareFeet: null, stories: null, yearBuilt: null }),
  };
}

/** A lot the way its seller would write it: in acres where they come out even, otherwise in square feet. */
export function lotAsTyped(squareFeet: number | null): { text: string; unit: LotUnit } {
  if (squareFeet === null) return { text: "", unit: "sqft" };
  const acres = Math.round((squareFeet / SQFT_PER_ACRE) * 100) / 100;
  if (acres >= 1 && Math.round(acres * SQFT_PER_ACRE) === squareFeet) return { text: acres.toLocaleString("en-US"), unit: "acres" };
  return { text: squareFeet.toLocaleString("en-US"), unit: "sqft" };
}

const LOT = /^(.*?)\s*(ac|acres?|sq\.?\s?ft\.?|sf|square feet)?\.?$/i;
const AMOUNT = /^(?=.*\d)(?:\d{1,3}(?:[, ]\d{3})+|\d*)(?:\.\d*)?$/;
const FRACTION = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/;

/**
 * A lot as people write it, in square feet: "7,500", "0.25 acres", "1/4 acre", "1 1/2 ac". Nothing is null, and what is no
 * size is NaN. A unit in the text wins over the one beside the box. Without either, a fraction and a number below a hundred
 * mean acres: no lot has 1.5 square feet.
 */
export function readLot(text: string, unit?: LotUnit): number | null {
  const [, typed = "", named] = LOT.exec(text.trim())!;
  if (!typed && !named) return null;
  const [, whole = "0", part, parts] = FRACTION.exec(typed) ?? [];
  const amount = part ? Number(whole) + Number(part) / (Number(parts) || Number.NaN) : AMOUNT.test(typed) ? Number(typed.replace(/[, ]/g, "")) : Number.NaN;
  const acres = named ? /^ac/i.test(named) : Boolean(part) || (unit ? unit === "acres" : amount < 100);
  return Math.round(amount * (acres ? SQFT_PER_ACRE : 1));
}

/** What people call a part of a building or a place in a park, and how it is written here. */
const UNIT_WORDS: Record<string, string> = {
  apartment: "Apt", apt: "Apt", lot: "Lot", sp: "Space", space: "Space", spc: "Space", ste: "Suite", suite: "Suite", trailer: "Trailer", trlr: "Trailer", unit: "Unit",
};
/** For a pattern. The key of an address leaves out the same words (app_private.address_key). */
export const ANY_UNIT_WORD = Object.keys(UNIT_WORDS).join("|");
const UNIT = new RegExp(`^(${ANY_UNIT_WORD})\\b\\.?\\s*#?\\s*(\\S.*)$`, "i");
/** Behind a number and a name: "1 Space Rd" has none. */
const UNIT_AFTER_STREET = new RegExp(`^(\\S+\\s+\\S.*?)[\\s,]+(#\\s*[\\w-]+|(?:${ANY_UNIT_WORD})\\b\\.?\\s*#?\\s*[\\w-]+)$`, "i");

/** "4b", "#4B" and "unit 4b" are all "Unit 4B". Other words stay: "Penthouse". */
export function unitText(typed: string) {
  const text = typed.replace(/\s+/g, " ").trim().replace(/^#\s*/, "");
  const [, word, number] = UNIT.exec(text) ?? [];
  if (word) return `${UNIT_WORDS[word.toLowerCase()]} ${number!.toUpperCase()}`;
  return /^(?=.*\d)[\w-]{1,8}$|^[a-z]$/i.test(text) ? `Unit ${text.toUpperCase()}` : text;
}

const HALVES: Record<string, string> = { "¼": "1/4", "½": "1/2", "¾": "3/4" };
/** The house behind has the number "1234½". Post office and lookups write "1234 1/2". */
export const withWholeNumber = (line: string) => line.replace(/^(\s*\d+)\s*([¼½¾])/, (_, number: string, part: string) => `${number} ${HALVES[part]}`);

/** Somebody who puts the unit behind the street means the same as somebody who uses the box for it. */
export function splitUnit(street: string, unit: string | null): { street: string; unit: string | null } {
  const [, line, behind] = UNIT_AFTER_STREET.exec(street) ?? [];
  const own = unit ? unitText(unit) : null;
  if (!line || !behind || (own && own !== unitText(behind))) return { street, unit: own };
  return { street: line.replace(/,$/, ""), unit: unitText(behind) };
}
