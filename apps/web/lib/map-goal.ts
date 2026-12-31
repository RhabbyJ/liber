import type { MapBox } from "@liber/validators";
import { COUNTY, type Area } from "./areas";
import { COUNTY_BOX } from "./map-county";
import { pinsAt, pinsFor, type Pin } from "./map-pins";
import type { LngLat, Margin } from "./map-projection";

/** What the map should show. A goal with the same key is reached once: after that people move the map as they like. */
export type Goal = {
  /** The server did not answer, so it is only the home without anybody who fits it. */
  alone?: boolean;
  box: MapBox;
  key: string;
  /** Free at the edges: names stand under their numbers, and the small print lies at the bottom. */
  margin?: Margin;
  maxZoom: number;
  /** Where the numbers stand at a zoom that must not lie under a button. */
  numbers?: (zoom: number) => LngLat[];
};

/** The whole mainland, which has room of its own around its places. */
export const WHOLE_COUNTY: Goal = { box: COUNTY_BOX, key: "county", margin: { bottom: 28, left: 8, right: 8, top: 8 }, maxZoom: 17 };
const AROUND_A_PLACE: Margin = { bottom: 44, left: 32, right: 32, top: 28 };
/** With room for the label of the home. */
const AROUND_A_HOME: Margin = { bottom: 64, left: 72, right: 72, top: 92 };

/** A chosen place at most this close, and a home a little further away, so one sees what lies around it. */
const CLOSEST = { home: 12, place: 13 };

/** A piece of the map, as the address keeps it. */
export const pieceGoal = (box: MapBox): Goal => ({ box, key: box.join(), maxZoom: 17 });

/** What a search shows on the map before anybody moves it. Null while that is not known yet. */
export function goalOf({ area, home, homeIn, pins, query, unknown }: {
  /** The chosen place, as soon as its box is here. */
  area: Pick<Area, "box" | "slug"> | null;
  home: { at: LngLat | null; id: string } | null;
  /** The places this home lies in. Null while the server looks, undefined when it did not answer. */
  homeIn: readonly string[] | null | undefined;
  pins: Pin[];
  query: { area: string | null; map: MapBox | null };
  /** The address names a place that does not exist. */
  unknown: boolean;
}): Goal | null {
  const county: Goal = { ...WHOLE_COUNTY, numbers: (zoom) => pinsAt(pins, zoom).map(({ at }) => at) };
  if (query.map) return query.map.join() === COUNTY_BOX.join() ? { ...county, key: query.map.join() } : pieceGoal(query.map);
  if (area) return { box: area.box, key: area.slug, margin: AROUND_A_PLACE, maxZoom: CLOSEST.place, numbers: standing(pins, pins.filter(({ at }) => contains(area.box, at))) };
  if (query.area && !unknown) return null;
  if (!home) return county;
  if (homeIn === null) return null;
  // Whoever fits wants one of the places the home lies in. Those who want all of the county are far away, in its middle.
  const fitting = pins.filter(({ areas }) => areas.some((slug) => homeIn?.includes(slug)));
  const near = fitting.filter(({ areas }) => areas.some((slug) => slug !== COUNTY && homeIn?.includes(slug)));
  // Of a home without a place on the map one sees at least where those look who want its city or its ZIP code.
  if (!home.at && !near.length) return county;
  const shown = near.length ? near : fitting;
  return {
    alone: !homeIn, box: boxAround([...(home.at ? [home.at] : []), ...shown.map(({ at }) => at)]), key: home.id, margin: AROUND_A_HOME, maxZoom: CLOSEST.home,
    numbers: standing(pins, shown),
  };
}

/** Where the numbers that stand for these pins are at a zoom. */
function standing(pins: Pin[], some: Pin[]) {
  const slugs = some.flatMap(({ areas }) => areas);
  return (zoom: number) => {
    const own = pinsFor(pins, slugs, zoom);
    return pinsAt(pins, zoom).filter(({ index }) => own.has(index)).map(({ at }) => at);
  };
}

/** As far out from here as it takes until these numbers are in view, too. */
export const furtherGoal = ([west, south, east, north]: MapBox, places: LngLat[]): Goal =>
  ({ box: boxAround([[west, south], [east, north], ...places]), key: "further", margin: AROUND_A_PLACE, maxZoom: 17 });

export const contains = ([west, south, east, north]: MapBox, [lng, lat]: LngLat) => lng >= west && lng <= east && lat >= south && lat <= north;

function boxAround(places: LngLat[]): MapBox {
  const [lngs, lats] = [places.map(([lng]) => lng), places.map(([, lat]) => lat)];
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}
