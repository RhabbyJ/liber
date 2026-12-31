import { COUNTY, type Area } from "../../lib/areas";
import { FIRST_ZOOM, type Pin } from "../../lib/map-pins";
import { scaleAt, toWorld } from "../../lib/map-projection";
import { placeName } from "../../lib/search-words";

/** Two pins need this much room between their middles: for the number itself and the line under it with the name. */
const ROOM = 58;
/** Places closer than this zoom can part share one pin for good: nobody should have to zoom in on a street for that. */
const LAST_SPLIT = 12.5;
const RANK = { city: 0, region: 1, neighborhood: 2, zip: 3 } as const;

type Place = Pick<Area, "center" | "city" | "name" | "slug" | "type" | "within">;
type Group = { areas: Place[]; buyers: Uint32Array; count: number; x: number; y: number };

/**
 * One pin per place somebody wants. `sets` has the places of every buyer, as numbers from `slugs`: "12,45;12;7,45".
 * Zooming out, the closest two pins become one again and again. Each time the different people are counted, because
 * somebody who wants both places is still one buyer.
 */
export function buildPins(places: Map<string, Place>, sets: string, slugs: Record<string, string>): Pin[] {
  const groups = shareMiddles(groupsOf(places, sets, slugs));
  const pins = groups.map(({ areas, count }): Pin => ({
    areas: areas.map(({ slug }) => slug), at: areas[0]!.center, count, from: 0, into: 0, more: [], names: areas.map(placeName), around: around(places, areas[0]!),
  }));
  const left = new Set(groups.keys());
  const nearest = groups.map((_, index) => nearestTo(index, groups, left));

  while (left.size > 1) {
    let one = -1;
    for (const index of left) if (one < 0 || nearest[index]!.distance < nearest[one]!.distance) one = index;
    const { distance, index: other } = nearest[one]!;
    const from = partsAt(distance);
    if (from < FIRST_ZOOM) break;
    const [stays, goes] = (order(groups[one]!, groups[other]!) || one - other) < 0 ? [one, other] : [other, one];
    left.delete(goes);
    Object.assign(pins[goes]!, { from, into: stays });
    takeIn(groups[stays]!, groups[goes]!);
    pins[stays]!.more.push([from, groups[stays]!.count, groups[stays]!.areas.length]);
    for (const index of left) if (nearest[index]!.index === goes || index === stays) nearest[index] = nearestTo(index, groups, left);
  }
  return pins;
}

/** The largest region and the city around a place, or the place itself where it is one. Not the county: that is around all of them. */
function around(places: Map<string, Place>, place: Place) {
  const larger = [place, ...(place.within ?? []).flatMap((slug) => places.get(slug) ?? [])].filter(({ slug }) => slug !== COUNTY); // the smallest first
  return (["region", "city"] as const).flatMap((kind) => larger.filter(({ type }) => type === kind).slice(-1).map(placeName));
}

/** Of two pins the town or neighborhood takes in the ZIP code, because its name says more. Between equals the one with more buyers stays. */
const order = (a: Group, b: Group) => Number(isZip(a)) - Number(isZip(b)) || b.count - a.count;
const isZip = ({ areas: [own] }: Group) => own!.type === "zip";

function groupsOf(places: Map<string, Place>, sets: string, slugs: Record<string, string>) {
  const groups = new Map<string, Group>();
  const buyers = sets ? sets.split(";") : [];
  buyers.forEach((wanted, buyer) => {
    for (const number of wanted ? wanted.split(",") : []) {
      let group = groups.get(number);
      if (!group) {
        const place = places.get(slugs[number] ?? "");
        if (!place) continue; // added since this server read the list of places
        const [x, y] = toWorld(place.center);
        groups.set(number, group = { areas: [place], buyers: new Uint32Array(Math.ceil(buyers.length / 32)), count: 0, x, y });
      }
      group.buyers[buyer >> 5]! |= 1 << (buyer & 31);
      group.count += 1;
    }
  });
  return [...groups.values()];
}

/** A town and the ZIP codes with the same middle are one pin at every zoom, and it carries the town's name. */
function shareMiddles(groups: Group[]) {
  const kept: Group[] = [];
  for (const group of groups.sort((a, b) => RANK[a.areas[0]!.type] - RANK[b.areas[0]!.type] || b.count - a.count || (a.areas[0]!.slug < b.areas[0]!.slug ? -1 : 1))) {
    const same = kept.find((other) => partsAt(Math.hypot(other.x - group.x, other.y - group.y)) > LAST_SPLIT);
    if (same) takeIn(same, group);
    else kept.push(group);
  }
  return kept;
}

function takeIn(group: Group, other: Group) {
  group.areas = [...group.areas, ...other.areas];
  let count = 0;
  for (let index = 0; index < group.buyers.length; index += 1) {
    const word = (group.buyers[index]! |= other.buyers[index]!);
    if (word) count += bitsIn(word);
  }
  group.count = count;
}

function nearestTo(own: number, groups: Group[], left: Iterable<number>) {
  const { x, y } = groups[own]!;
  const best = { distance: Number.POSITIVE_INFINITY, index: -1 };
  for (const index of left) {
    if (index === own) continue;
    const distance = Math.hypot(groups[index]!.x - x, groups[index]!.y - y);
    if (distance < best.distance) Object.assign(best, { distance, index });
  }
  return best;
}

/** The zoom from which two places this far apart have room for a pin each, rounded up. */
const partsAt = (distance: number) => (distance ? Math.ceil(Math.log2(ROOM / (distance * scaleAt(0))) * 100) / 100 : Number.POSITIVE_INFINITY);

function bitsIn(word: number) {
  let bits = word - ((word >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return (((bits + (bits >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
