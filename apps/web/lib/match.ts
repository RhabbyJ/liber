import {
  describes, HOME_CONDITIONS, HOME_FEATURES, HOME_TYPES, labelOf, type HomeCondition, type HomeFeature, type HomeType,
} from "@liber/validators";
import { countOf, inSentence, listOf, money, moneyRange, number, phraseOf } from "./format";
import { lotSizeText, lotWish, sizeWish } from "./home-text";

/** What a buyer is looking for. An empty list or null means they did not say, so anything fits. */
export type Wishes = {
  areas: { id: string; name: string; slug: string }[];
  bathroomsMin: number | null;
  bedroomsMin: number | null;
  budgetMax: number | null;
  budgetMin: number | null;
  conditions: HomeCondition[];
  homeTypes: HomeType[];
  lotSizeMax: number | null;
  lotSizeMin: number | null;
  mustHaves: HomeFeature[];
  niceToHaves: HomeFeature[];
  squareFeetMax: number | null;
  squareFeetMin: number | null;
  yearBuiltMin: number | null;
};

/** The facts of a home that wishes are compared with. Null means the seller has not said. */
export type HomeToMatch = {
  baths: number | null;
  beds: number | null;
  condition: HomeCondition | null;
  /** Empty means the seller has not said, like null elsewhere. */
  features: HomeFeature[];
  /** Whether it lies in an area the buyer named; the server knows, null when it was not asked. */
  inArea?: boolean | null;
  lotSize: number | null;
  /** Whether it lies close to such an area, for a search that lists those buyers too. */
  nearArea?: boolean | null;
  price: number | null;
  squareFeet: number | null;
  type: HomeType | null;
  yearBuilt: number | null;
};

export type MatchKey = "area" | "baths" | "beds" | "budget" | "condition" | "lot" | "must" | "nice" | "size" | "type" | "year";
export type MatchLine = {
  /** Where a number misses: the home's minus the end of the wish it misses, so more than wanted is positive. */
  by?: number;
  /** What the home has: "3 beds", "$1,150,000". Empty when it does not say. */
  home: string;
  key: MatchKey;
  label: string;
  /** The must-haves the home does not have: "Garage and yard". */
  lacks?: string;
  /** The home lies in none of the places, but right beside one. */
  near?: true;
  /** How many of the nice-to-haves the home has. */
  nice?: number;
  /** "unknown": the home does not say. It never counts against the home. "extra": only nice to have, and never counted. */
  result: "extra" | "fits" | "misses" | "unknown";
  /** `by` as a part of that end: 0.02 for $25,000 over $1,250,000. */
  share?: number;
  /** What the buyer asked for: "4 or more". */
  wish: string;
};

/**
 * Compares a home with what a buyer wants, one line per wish the buyer expressed. The search in the database applies
 * the same rules (server/search), so a change here belongs there too; match.test.ts and the journey keep them together.
 */
export function matchHome(home: HomeToMatch, wishes: Wishes): MatchLine[] {
  const lines: MatchLine[] = [];
  const add = (key: MatchKey, label: string, wish: string, has: string, fits: boolean | null, more: Partial<MatchLine> = {}) => {
    lines.push({ home: has, key, label, result: fits === null ? "unknown" : fits ? "fits" : "misses", wish, ...more });
  };
  const addNumber = (key: MatchKey, label: string, wish: string, has: string, value: number | null, min: number | null, max: number | null = null) => {
    const end = value === null ? null : min && value < min ? min : max && value > max ? max : null;
    const by = value !== null && end !== null ? value - end : 0;
    add(key, label, wish, has, value === null ? null : !by, by && end ? { by, share: Math.abs(by) / end } : {});
  };

  if (wishes.areas.length && home.inArea !== undefined) {
    add("area", "Area", listOf(wishes.areas.map(({ name }) => name), "or"), home.inArea ? "In the area" : home.inArea === false ? "Outside" : "", home.inArea,
      home.inArea === false && home.nearArea ? { near: true } : {});
  }
  if (wishes.budgetMin || wishes.budgetMax) {
    // To the dollar, like the price beside it: "Up to $1.26M" would contradict that $1,258,000 is too much for $1,255,000.
    addNumber("budget", "Price", moneyRange(wishes.budgetMin, wishes.budgetMax, money), home.price ? money(home.price) : "", home.price, wishes.budgetMin, wishes.budgetMax);
  }
  if (wishes.homeTypes.length) {
    add("type", "Home type", phraseOf(wishes.homeTypes.map((type) => labelOf(HOME_TYPES, type)), "or"), labelOf(HOME_TYPES, home.type), home.type ? wishes.homeTypes.includes(home.type) : null);
  }
  // Land has no rooms and a condo no lot of its own: those wishes are about the other homes such a buyer would take.
  const { lot, rooms } = home.type ? describes(home.type) : { lot: true, rooms: true };
  if (rooms && wishes.bedroomsMin) addNumber("beds", "Bedrooms", `${wishes.bedroomsMin} or more`, home.beds === null ? "" : countOf(home.beds, "bed"), home.beds, wishes.bedroomsMin);
  if (rooms && wishes.bathroomsMin) addNumber("baths", "Bathrooms", `${number(wishes.bathroomsMin)} or more`, home.baths === null ? "" : countOf(home.baths, "bath"), home.baths, wishes.bathroomsMin);
  if (rooms && (wishes.squareFeetMin || wishes.squareFeetMax)) {
    addNumber("size", "Size", sizeWish(wishes), home.squareFeet ? `${number(home.squareFeet)} sqft` : "", home.squareFeet, wishes.squareFeetMin, wishes.squareFeetMax);
  }
  if (lot && (wishes.lotSizeMin || wishes.lotSizeMax)) {
    addNumber("lot", "Lot", lotWish(wishes), home.lotSize ? lotSizeText(home.lotSize) : "", home.lotSize, wishes.lotSizeMin, wishes.lotSizeMax);
  }
  if (rooms && wishes.yearBuiltMin) addNumber("year", "Year built", `${wishes.yearBuiltMin} or newer`, home.yearBuilt ? String(home.yearBuilt) : "", home.yearBuilt, wishes.yearBuiltMin);
  if (rooms && wishes.conditions.length) {
    add("condition", "Condition", phraseOf(wishes.conditions.map((value) => labelOf(HOME_CONDITIONS, value)), "or"), labelOf(HOME_CONDITIONS, home.condition), home.condition ? wishes.conditions.includes(home.condition) : null);
  }
  const said = home.features.length > 0;
  const all = (features: HomeFeature[]) => (features.length > 1 ? "Has it all" : "Has it");
  if (rooms && wishes.mustHaves.length) {
    const missing = wishes.mustHaves.filter((feature) => !home.features.includes(feature));
    add("must", "Must have", names(wishes.mustHaves), !said ? "" : missing.length ? inHome("No", missing) : all(wishes.mustHaves), said ? !missing.length : null, said && missing.length ? { lacks: names(missing) } : {});
  }
  if (rooms && wishes.niceToHaves.length) {
    const has = wishes.niceToHaves.filter((feature) => home.features.includes(feature));
    const none = wishes.niceToHaves.length > 1 ? "None of them" : inHome("No", wishes.niceToHaves);
    add("nice", "Nice to have", names(wishes.niceToHaves), !said ? "" : !has.length ? none : has.length === wishes.niceToHaves.length ? all(has) : inHome("Has", has), null, { nice: has.length, result: "extra" });
  }
  return lines;
}

const names = (features: HomeFeature[], joiner?: string) => phraseOf(features.map((feature) => labelOf(HOME_FEATURES, feature)), joiner);

/** "Has garage and yard", "No garage or yard". A single story is nothing that a home has or lacks. */
function inHome(word: "Has" | "No", features: HomeFeature[]) {
  const things = features.filter((feature) => feature !== "SINGLE_STORY");
  const stories = word === "Has" ? "single story" : "more than one story";
  const text = listOf([
    ...(things.length ? [`${word} ${inSentence(names(things, word === "Has" ? "and" : "or"))}`] : []), ...(things.length < features.length ? [stories] : []),
  ], "and");
  return text[0]!.toUpperCase() + text.slice(1);
}

/** For "Fits 5 of 8 wishes". Nice-to-haves are left out, so every home is measured against the same number. */
export function fitCount(lines: MatchLine[]) {
  const wishes = lines.filter(({ result }) => result !== "extra");
  return { fits: wishes.filter(({ result }) => result === "fits").length, unknown: wishes.filter(({ result }) => result === "unknown").length, wishes: wishes.length };
}

/**
 * How far a home is from what a buyer wants, for "best fit": 0 when it misses nothing. A wish counts one, a place
 * elsewhere three, and the price more the further off it is, eleven at most. The search sorts by the same number
 * (server/search/demand-query.ts).
 */
export const howFarOff = (lines: MatchLine[]) => lines.reduce((sum, { key, result, share = 0 }) =>
  sum + (result !== "misses" ? 0 : key === "area" ? 3 : key === "budget" ? 1 + Math.min(10, 10 * share) : 1), 0);

const ORDER = { extra: 3, fits: 2, misses: 0, unknown: 1 } as const;
/** What misses first, then what the home does not say, and last what is only nice to have. */
export const worstFirst = (lines: MatchLine[]) => [...lines].sort((one, other) => ORDER[one.result] - ORDER[other.result]);

/** "$25,000 over their budget", "1 bed too few", "300 sqft too small": by how much a number misses. Null for everything else. */
export function missText({ by, key }: MatchLine, reader: "BUYER" | "SELLER" = "SELLER") {
  if (!by) return null;
  const off = Math.abs(by);
  switch (key) {
    case "budget": return `${money(off)} ${by > 0 ? "over" : "under"} ${reader === "BUYER" ? "your" : "their"} budget`;
    case "beds": return `${countOf(off, "bed")} too few`;
    case "baths": return off === 0.5 ? "Half a bath too few" : `${countOf(off, "bath")} too few`;
    case "size": return `${number(off)} sqft too ${by > 0 ? "large" : "small"}`;
    case "lot": return `Lot ${lotSizeText(off)} too ${by > 0 ? "large" : "small"}`;
    default: return null;
  }
}

const MARKS = {
  fits: { icon: "check", words: "Fits" }, misses: { icon: "close", words: "Doesn't fit" }, unknown: { icon: "minus", words: "Not stated" },
} as const;

/** The sign before a wish, and what it says to whoever cannot see it. What is only nice to have gets none: a home without it misses nothing. */
export function markOf({ by = 0, key, result }: MatchLine) {
  if (result === "extra") return null;
  // To cost less than somebody would spend is no fault. How much less stands beside it.
  return key === "budget" && by < 0 ? { icon: "minus", words: "" } as const : MARKS[result];
}
