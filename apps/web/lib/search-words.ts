import { BADGES, EMPTY_SEARCH, FINANCING, HOME_CONDITIONS, HOME_TYPES, labelOf, TIMELINES, type HomeKey, type SearchQuery } from "@liber/validators";
import { countOf, number, phraseOf, shortMoney } from "./format";
import { areaInText, wishName, type Area } from "./areas";
import type { HomeFacts } from "./home-facts";
import { featureNames, lotText } from "./home-text";
import { showsCounty } from "./map-county";
import type { SearchAnswer } from "./search-answer";

// A search in words: on the filter buttons, as the name of a saved search and where nothing was found.

/** The filters about the home, and those about the buyer. "Clear filters" takes both away; the place and the order stay. */
export const HOME_KEYS: readonly HomeKey[] = ["price", "beds", "baths", "type", "size", "lot", "year", "condition", "features"];
const BUYER_KEYS = ["financing", "badges", "within", "invited"] as const;
/** What the button "More" holds. */
export const MORE_KEYS = ["condition", "features", "size", "lot", "year", ...BUYER_KEYS] as const;

export const isSet = (query: SearchQuery, key: keyof SearchQuery) => {
  const value = query[key];
  return Array.isArray(value) ? value.length > 0 : value !== null;
};

const FILTERS = [...HOME_KEYS, ...BUYER_KEYS];
export const NO_FILTERS = Object.fromEntries(FILTERS.map((key) => [key, EMPTY_SEARCH[key]])) as Partial<SearchQuery>;
export const isFiltered = (query: SearchQuery) => FILTERS.some((key) => isSet(query, key));

/** "3 bd, 2.5 ba", "Studio", "2 ba", or "" */
export function roomsText(beds: number | null, baths: number | null) {
  return [beds === null ? "" : beds === 0 ? "Studio" : `${beds} bd`, baths === null ? "" : `${number(baths)} ba`].filter(Boolean).join(", ");
}

export const NOT_INVITED = "Not invited yet";

const said = <T>(value: T | "any" | null) => (value === "any" ? null : value);

/** Every filter as a short phrase, the most telling first: "$1.15M", "3 bd, 2.5 ba", "House", "Garage and pool", "Pre-approved". */
export function filterTexts(query: SearchQuery): string[] {
  const [price, size, lot, year] = [said(query.price), said(query.size), said(query.lot), said(query.year)];
  return [
    price ? shortMoney(price) : "",
    roomsText(said(query.beds), said(query.baths)),
    labelOf(HOME_TYPES, said(query.type)),
    size ? `${number(size)} sqft` : "",
    lot ? lotText(lot) : "",
    year ? `Built ${year}` : "",
    labelOf(HOME_CONDITIONS, said(query.condition)),
    phraseOf(featureNames(said(query.features) ?? [])),
    phraseOf(query.financing.map((value) => labelOf(FINANCING, value)), "or"),
    phraseOf(query.badges.map((value) => labelOf(BADGES, value))),
    query.within ? labelOf(TIMELINES, query.within) : "",
    query.invited ? NOT_INVITED : "",
  ].filter(Boolean);
}

/** Whether a search keeps to a piece of the map. Whoever sees the whole county has not chosen one. */
const hasPiece = ({ map }: SearchQuery) => map !== null && !showsCounty(map);

/** A place by a name that says where it is: "Pasadena", "Echo Park 90026". */
export const placeName = ({ city, name, type }: Pick<Area, "city" | "name" | "type">) => (type === "zip" ? wishName({ city, label: name }) : name);

/** `near`: the place in the middle of the map, which tells two pieces of it apart. */
type Names = { area?: string | null; home?: string | null; near?: string | null };

/** The city or neighborhood in the middle of a piece of the map. */
export function placeInView(query: SearchQuery, areas: Pick<Area, "center" | "name" | "type">[]) {
  if (!query.map) return null;
  const [west, south, east, north] = query.map;
  const distance = ({ center: [lng, lat] }: Pick<Area, "center">) => Math.hypot((lng - (west + east) / 2) * 0.83, lat - (south + north) / 2); // a degree of longitude is shorter here
  const towns = areas.filter(({ type }) => type === "city" || type === "neighborhood");
  return towns.reduce((best, area) => (!best || distance(area) < distance(best) ? area : best), towns[0])?.name ?? null;
}

/** One of the seller's homes in the middle of a sentence: "1200 Oak St", "your condo in Burbank". */
export const homeInText = ({ address, name }: Pick<HomeFacts, "address" | "name">) => (address ? name : `your ${name[0]!.toLowerCase()}${name.slice(1)}`);

/**
 * The heading of the page, and its name in the browser: "Buyers for 1200 Oak St", "Buyers for your condo in Burbank", "Home
 * buyers in the South Bay", and "Other buyers in Pasadena" for somebody who only buys.
 */
export function searchTitle(query: SearchQuery, { area, buying = false, home }: { area?: Pick<Area, "city" | "name" | "type"> | null; buying?: boolean; home?: Pick<HomeFacts, "address" | "name"> | null }) {
  if (home) return `Buyers for ${homeInText(home)}`;
  return `${buying ? "Other" : "Home"} buyers in ${area ? areaInText({ name: placeName(area), type: area.type }) : (hasPiece(query) ? "this map area" : "Los Angeles County")}`;
}

/** What a saved search is called until its owner calls it something else: "Buyers for 1200 Oak St", "Pasadena, $1.15M, 3 bd". */
export function searchName(query: SearchQuery, { area, home, near }: Names) {
  const place = area ?? (hasPiece(query) ? mapText(near) : null);
  const parts = home ? [`Buyers for ${home}`, ...(place ? [place] : [])] : [place ?? "Los Angeles County", ...filterTexts(query)];
  let name = parts[0]!;
  for (const part of parts.slice(1)) if (name.length + part.length + 2 <= 60) name += `, ${part}`;
  return name.slice(0, 80);
}

const mapText = (near?: string | null) => (near ? `Around ${near}` : "Part of the map");

/** Everything a saved search asks for: "a10 Team Grove", "Pasadena", "$1.15M", "3 bd". */
export const searchAsks = (query: SearchQuery, { area, home, near }: Names) =>
  [home ?? "", area ?? (hasPiece(query) ? mapText(near) : home ? "" : "Los Angeles County"), ...filterTexts(query)].filter(Boolean);

/** The line under a saved search: what it asks for and its name does not say already. */
export const summaryOf = (asks: string[], name: string) => asks.filter((ask) => !name.includes(ask)).join(" · ");

const WITHOUT: Partial<Record<keyof SearchQuery, string>> = {
  area: "in the whole county", badges: "without these badges", baths: "with any number of baths", beds: "with any number of beds", condition: "in any condition",
  features: "with other features", financing: "with any way of paying", invited: "you have invited already", lot: "with any lot size", map: "on the rest of the map", price: "at another price", size: "of any size",
  type: "with any home type", within: "with more time", year: "from any year",
};

/** "Show 12 buyers with any number of baths", "Show 2 buyers who pay up to $650K": what taking this one filter away would bring. */
export function withoutText({ drop, from, more, upTo }: NonNullable<SearchAnswer["advice"]>) {
  const other = upTo ? `who ${more === 1 ? "pays" : "pay"} up to ${shortMoney(upTo)}` : from ? `who ${more === 1 ? "starts" : "start"} at ${shortMoney(from)}` : WITHOUT[drop];
  return `Show ${countOf(more, "buyer")} ${other ?? "without this filter"}`;
}

/** For a home, before anybody chooses it: "9 buyers fit 1200 Oak St.", "2 buyers come close to 1200 Oak St.", or nothing. */
export function fitsHomeText({ close, exact }: { close: number; exact: number }, home: Pick<HomeFacts, "address" | "name">) {
  if (exact) return `${buyersText(exact, true)} ${homeInText(home)}.`;
  return close ? `${countOf(close, "buyer")} ${close === 1 ? "comes" : "come"} close to ${homeInText(home)}.` : "";
}

/** "42 buyers", "42 buyers fit", "1 buyer fits" */
export const buyersText = (count: number, comparing: boolean) => `${countOf(count, "buyer")}${comparing ? (count === 1 ? " fits" : " fit") : ""}`;
