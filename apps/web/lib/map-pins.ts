import { COUNTY } from "./areas";
import { countOf, listOf, number } from "./format";
import type { LngLat } from "./map-projection";

/** The map does not zoom out further. All of the county still fits on a phone on its side. */
export const FIRST_ZOOM = 6;

/**
 * A number on the map: how many different buyers want a place. Where pins would lie on each other one of them also
 * stands for the others, and the server has counted for every zoom how many different people that are.
 */
export type Pin = {
  /** The places it always stands for, by slug: a town and its ZIP code often have the same middle. */
  areas: string[];
  at: LngLat;
  count: number;
  /** Shown from this zoom on. Below it the pin with the number `into` stands for this one. 0: always shown. */
  from: number;
  into: number;
  /** Below each of these zooms it stands for more: how many buyers and places then. The highest zoom comes first. */
  more: [below: number, count: number, places: number][];
  /** What its own places are called, the best known first. */
  names: string[];
  /** Where its first place lies: the part of the county and the city, such as "Westside LA" and "Los Angeles". */
  around: string[];
};

export type ShownPin = Pin & {
  /** Its number among all pins. */
  index: number;
  /** The zoom from which it stands for fewer places again; null when it stands for its own only. */
  opensAt: number | null;
  /** How many places it stands for now. */
  places: number;
};

/** The pins of this zoom, each with its number of buyers. */
export function pinsAt(pins: Pin[], zoom: number): ShownPin[] {
  return pins.flatMap((pin, index) => {
    if (zoom < pin.from) return [];
    const now = pin.more.filter(([below]) => zoom < below).at(-1);
    return [{ ...pin, count: now?.[1] ?? pin.count, index, opensAt: now?.[0] ?? null, places: now?.[2] ?? pin.areas.length }];
  });
}

/** So few that their list says more than another look at the map, even when they want places next to each other. */
export const FEW_BUYERS = 4;

/** Whether pressing it lists its buyers. Any other stands for several places, and the map goes closer. */
export const listsBuyers = ({ count, opensAt }: Pick<ShownPin, "count" | "opensAt">) => opensAt === null || count <= FEW_BUYERS;

/** "940", "1.2K", "12K": as much as a pin has room for. */
export const shortCount = (count: number) => (count < 1_000 ? String(count) : `${count < 9_950 ? Number((count / 1_000).toFixed(1)) : Math.round(count / 1_000)}K`);

/** The zooms at which the pins change. Between two of them they stay the same. */
export const pinSteps = (pins: Pin[]) => [...new Set(pins.flatMap(({ from, more }) => [from, ...more.map(([below]) => below)]))].sort((a, b) => a - b);

/** The number of the pin that stands for this one at this zoom. */
function standsIn(pins: Pin[], own: number, zoom: number) {
  let index = own;
  while (zoom < pins[index]!.from) index = pins[index]!.into;
  return index;
}

/** Which pins stand for these places at this zoom. */
export function pinsFor(pins: Pin[], slugs: readonly string[], zoom: number): Set<number> {
  const wanted = new Set(slugs);
  return new Set(pins.flatMap(({ areas }, index) => (areas.some((slug) => wanted.has(slug)) ? [standsIn(pins, index, zoom)] : [])));
}

/** All a pin stands for at this zoom, itself first. */
export const pinsUnder = (pins: Pin[], index: number, zoom: number) => [pins[index]!, ...pins.filter((_, own) => own !== index && standsIn(pins, own, zoom) === index)];
export const areasUnder = (pins: Pin[], index: number, zoom: number) => pinsUnder(pins, index, zoom).flatMap(({ areas }) => areas);

/** The one place these pins stand for, or null when there are several. Whoever wants all of the county is there too, but that is no place of its own. */
export function onlyPlace(under: Pick<Pin, "areas" | "names">[]) {
  const [only, ...others] = under.flatMap(({ areas, names }) => areas.map((slug, at) => ({ name: names[at]!, slug }))).filter(({ slug }) => slug !== COUNTY);
  return only && !others.length ? only : null;
}

/** Beside "Pasadena" the ZIP code "Pasadena 91101" is only "91101". */
const inShort = (names: string[]) => names.map((name) => name.replace(/^(.+) (\d{5})$/, (all, place: string, zip: string) => (names.includes(place) ? zip : all)));

/** "Pasadena", "Pasadena and Altadena", "Pasadena, 91101 and 4 more" */
export const placeNames = (names: string[]) => listOf(names.length > 3 ? [...inShort(names).slice(0, 2), `${number(names.length - 2)} more`] : inShort(names));

/** "Pasadena", "Pasadena or 91101", "Pasadena or one of 4 places close by" */
export function placesText({ names, places }: Pick<ShownPin, "names" | "places">) {
  const named = inShort(names).slice(0, 2);
  const rest = places - named.length;
  return rest > 0 ? `${listOf(named, "or")} or ${rest === 1 ? "a place" : `one of ${rest} places`} close by` : listOf(named, "or");
}

/** "12 buyers want Pasadena" */
export const wantText = (pin: Pick<ShownPin, "count" | "names" | "places">) => `${countOf(pin.count, "buyer")} ${pin.count === 1 ? "wants" : "want"} ${placesText(pin)}`;
