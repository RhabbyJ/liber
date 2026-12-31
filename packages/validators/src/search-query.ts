// The map page's address. It holds everything the page shows: what the seller says about the home, what the buyer has to
// bring, the area, the piece of the map and the order. Browser and server read it with the same function, so there is
// no zod in here.
import {
  BADGES, FINANCING, HOME_CONDITIONS, HOME_FEATURES, HOME_TYPES, LIMITS, TIMELINES, valuesOf, type Badge, type Financing, type HomeCondition, type HomeFeature,
  type HomeType, type Timeline,
} from "./catalog";
import { describes } from "./property-rules";

export const SORTS = [
  { label: "Best match", value: "best" },
  { label: "Newest", value: "new" },
  { label: "Highest budget", value: "budget" },
  { label: "Recently active", value: "active" },
] as const;
/** "changed": who came in or changed something last. Links that speak of new buyers have it; the menu calls it "Newest" too. */
export type Sort = (typeof SORTS)[number]["value"] | "changed";

/** How many buyers one page of the list holds. */
export const SEARCH_PAGE = 24;

/** Something about the home: a value, null when nothing was said, or "any" when the chosen home has it but should not be asked for. */
export type Given<T> = T | "any" | null;
/** West, south, east and north of what the map shows, once somebody moved it. */
export type MapBox = [west: number, south: number, east: number, north: number];

export type SearchQuery = {
  /** The slug of the area buyers have to want. */
  area: string | null;
  badges: Badge[];
  baths: Given<number>;
  beds: Given<number>;
  condition: Given<HomeCondition>;
  features: Given<HomeFeature[]>;
  financing: Financing[];
  /** One of the seller's own homes. Its facts count wherever nothing else is given. */
  home: string | null;
  /** Only buyers this seller has not invited: for the chosen home, without one at all. */
  invited: "no" | null;
  lot: Given<number>;
  map: MapBox | null;
  page: number;
  price: Given<number>;
  size: Given<number>;
  /** Null: the order that suits the search. */
  sort: Sort | null;
  type: Given<HomeType>;
  /** The latest a buyer may plan to buy. */
  within: Timeline | null;
  year: Given<number>;
};
export type HomeKey = "baths" | "beds" | "condition" | "features" | "lot" | "price" | "size" | "type" | "year";

export const EMPTY_SEARCH: SearchQuery = {
  area: null, badges: [], baths: null, beds: null, condition: null, features: null, financing: [], home: null, invited: null, lot: null, map: null, page: 1, price: null,
  size: null, sort: null, type: null, within: null, year: null,
};

/** The place that is everything LiberDoor covers. A search looks there anyway, so as a place it is the same as none. */
const EVERYWHERE = "los-angeles-county";
const ROOMS: readonly (keyof SearchQuery)[] = ["baths", "beds", "condition", "features", "size", "year"];

/** Whether there is anything to ask a home of this type about it: land has no rooms, a condo no lot of its own. */
export function hasFact(type: HomeType | "any" | null | undefined, key: keyof SearchQuery) {
  if (!type || type === "any") return true;
  const { lot, rooms } = describes(type);
  return key === "lot" ? lot : rooms || !ROOMS.includes(key);
}

/** "MOVE_IN_READY" in an address is "move-in-ready". */
const toWord = (code: string) => code.toLowerCase().replaceAll("_", "-");
const oneOf = <const T extends string>(values: readonly T[]) => (text: string) => values.find((value) => toWord(value) === toWord(text.trim())) ?? null;
/** In the list's own order, each once. Null when one of them is unknown. */
const someOf = <const T extends string>(values: readonly T[]) => (text: string) => {
  const chosen = text.split(",").filter((word) => word.trim()).map(oneOf(values));
  return chosen.length && chosen.every((value) => value !== null) ? values.filter((value) => chosen.includes(value)) : null;
};
const numberIn = (min: number, max: number, step = 1) => (text: string) => {
  const value = /^\d{1,9}(?:\.\d{1,2})?$/.test(text) ? Number(text) : Number.NaN;
  return value >= min && value <= max && Number.isInteger(value / step) ? value : null;
};
const orAny = <T>(read: (text: string) => T | null) => (text: string): Given<T> => (text === "any" ? "any" : read(text));
const like = (pattern: RegExp) => (text: string) => (pattern.test(text) ? text : null);

function box(text: string): MapBox | null {
  const sides = text.split(",").map((side) => (/^-?\d{1,3}(?:\.\d{1,6})?$/.test(side) ? Number(side) : Number.NaN));
  const [west, south, east, north] = sides as MapBox;
  return sides.length === 4 && west < east && south < north && west >= -180 && east <= 180 && south >= -85 && north <= 85 ? roundBox([west, south, east, north]) : null;
}
/** About a hundred metres: enough for a map, and small moves stay the same address. */
const round = (degrees: number) => Math.round(degrees * 1_000) / 1_000;
/** The piece of the map the way an address holds it. A low map at the closest zoom can show less than one step, and gets a whole one. */
export function roundBox(sides: MapBox): MapBox {
  const [west, south, east, north] = sides.map(round) as MapBox;
  return [west, south, east > west ? east : round(west + 0.001), north > south ? north : round(south + 0.001)];
}

const READ: { [Key in keyof SearchQuery]: (text: string) => SearchQuery[Key] | null } = {
  area: like(/^(?=.{1,80}$)[a-z0-9]+(?:-[a-z0-9]+)*$/),
  badges: someOf(valuesOf(BADGES)),
  baths: orAny(numberIn(0.5, LIMITS.baths, 0.5)),
  beds: orAny(numberIn(0, LIMITS.beds)),
  condition: orAny(oneOf(valuesOf(HOME_CONDITIONS))),
  features: orAny(someOf(valuesOf(HOME_FEATURES))),
  financing: someOf(valuesOf(FINANCING)),
  home: like(/^[A-Za-z0-9_-]{1,64}$/),
  invited: oneOf(["no"]),
  lot: orAny(numberIn(1, LIMITS.lot)),
  map: box,
  page: numberIn(1, 10_000),
  price: orAny(numberIn(1, LIMITS.price)),
  size: orAny(numberIn(1, LIMITS.feet)),
  sort: oneOf([...SORTS.map(({ value }) => value), "changed"]),
  type: orAny(oneOf(valuesOf(HOME_TYPES))),
  within: oneOf(valuesOf(TIMELINES).filter((value) => value !== "FLEXIBLE")),
  year: orAny(numberIn(LIMITS.year.min, LIMITS.year.max)),
};
/** The names in an address, in the order they are written. */
const NAMES: readonly (readonly [name: string, key: keyof SearchQuery])[] = [
  ["area", "area"], ["home", "home"], ["price", "price"], ["beds", "beds"], ["baths", "baths"], ["type", "type"], ["sqft", "size"], ["lot", "lot"], ["year", "year"],
  ["condition", "condition"], ["features", "features"], ["financing", "financing"], ["within", "within"], ["badges", "badges"], ["invited", "invited"], ["sort", "sort"], ["map", "map"], ["page", "page"],
];

/** Without what says nothing: bedrooms for a piece of land, or "any" where no home says something else. */
export function withoutNothing(query: SearchQuery): SearchQuery {
  const kept = Object.entries(query).map(([key, value]) => [key, !hasFact(query.type, key as keyof SearchQuery) || (value === "any" && !query.home) ? null : value]);
  return Object.fromEntries(kept) as SearchQuery;
}

type Params = { get(name: string): string | null } | Record<string, string | string[] | undefined>;

/**
 * Reads an address the way somebody may have shortened, shared or damaged it. What makes no sense is left out and named in
 * `unread`, so the page can say so. What says nothing is left out as well: the whole county, or bedrooms for a piece of land.
 */
export function readSearch(from: Params | string): { query: SearchQuery; unread: string[] } {
  const params = typeof from === "string" ? new URLSearchParams(from.slice(0, 4_000)) : from;
  const query: SearchQuery = { ...EMPTY_SEARCH };
  const unread: string[] = [];
  for (const [name, key] of NAMES) {
    const given = isGetter(params) ? params.get(name) : params[name];
    const text = Array.isArray(given) ? given[0] : given;
    if (!text) continue;
    const value = text.length <= 400 ? READ[key](text) : null;
    if (value === null) unread.push(name);
    else Object.assign(query, { [key]: value });
  }
  if (query.area === EVERYWHERE) query.area = null;
  return { query: withoutNothing(query), unread };
}
const isGetter = (params: Params): params is { get(name: string): string | null } => typeof params.get === "function";

/** The one way to write a search: "area=pasadena&price=1150000". Empty when nothing is chosen. */
export function writeSearch(query: Partial<SearchQuery>) {
  return NAMES.flatMap(([name, key]) => {
    const value = query[key];
    if (value === null || value === undefined || (key === "page" && value === 1) || (Array.isArray(value) && !value.length)) return [];
    if (!hasFact(query.type, key) || (value === "any" && !query.home)) return [];
    const text = key === "map" ? roundBox(value as MapBox).join(",")
      : Array.isArray(value) ? value.map((code) => toWord(String(code))).join(",")
        : key === "home" || typeof value === "number" ? String(value) : toWord(value as string);
    return [`${name}=${text}`];
  }).join("&");
}

/** What makes two searches the same one: not their order, and not how far somebody has read. */
export const searchKey = (query: SearchQuery) => writeSearch({ ...query, page: 1, sort: null });

/** How often somebody hears about new buyers of a saved search. */
export const ALERTS = [
  { label: "Off", value: "OFF" },
  { label: "Daily", value: "DAILY" },
  { label: "Instant", value: "INSTANT" },
] as const;
export type Alert = (typeof ALERTS)[number]["value"];
/** The longest name of a saved search. */
export const SEARCH_NAME_MAX = 80;
/** How many searches one person can keep: as many as somebody can still keep an eye on. */
export const MOST_SAVED = 50;
