import { COUNTY } from "./areas";
import { pinsUnder, type Pin, type ShownPin } from "./map-pins";
import { project, type LngLat, type Rect } from "./map-projection";

/** A name beside its number, as demand-map.module.css writes it, and how much air it needs. */
const NAME = { air: 4, gap: 1, line: 16, most: 124 };
/** The label of the seller's home above or below its point, with its arrow. */
const HOME = { gap: 6, height: 30 };
/** Pixels between two places from which on no name of the one reaches a name of the other. */
const APART = { down: 150, right: 500 };

/** How wide and high a number is. */
export const sizeOf = (count: number) => (count < 10 ? 32 : count < 100 ? 38 : 44);

/** The names are placed anew after each quarter of a zoom. In between they go along with their numbers. */
const LOOK = 0.25;
export const lookOf = (zoom: number) => Math.floor(zoom / LOOK) * LOOK;

/** Where a name stands: under its number if there is room, otherwise somewhere else beside it. */
const SIDES = ["below", "above", "right", "left"] as const;
export type Name = {
  lines: string[];
  /** Null when there is no room for it. */
  side: (typeof SIDES)[number] | null;
};

const isZip = (name: string) => /\d{5}$/.test(name);

/**
 * "Pasadena", or "Pasadena +3" when the number stands for three more places. ZIP codes only count among each other: beside a
 * town they lie in one that is named.
 */
function nameOf(pins: Pin[], { index, names: [first] }: ShownPin, zoom: number) {
  const places = pinsUnder(pins, index, zoom).flatMap(({ areas, names }) => names.filter((name, at) => (isZip(first!) || !isZip(name)) && areas[at] !== COUNTY));
  const more = places.filter((name) => name !== first).length;
  return more ? `${first} +${more}` : first!;
}

/** A long name goes on two lines: where it is two names, before its ZIP code, or as even as its words allow. */
function linesOf(name: string, widthOf: (text: string) => number) {
  if (widthOf(name) <= NAME.most) return [name];
  const zip = name.search(/ \d{5}\b/);
  const places = zip > 0 && widthOf(name.slice(0, zip)) <= NAME.most ? [zip] : name.includes("/") ? [name.indexOf("/") + 1] : [...name.matchAll(/ (?!\+)/g)].map(({ index }) => index);
  const cuts = places.map((at) => [name.slice(0, at).trim(), name.slice(at).trim()]);
  const widest = (lines: string[]) => Math.max(...lines.map(widthOf));
  return cuts.reduce((best, cut) => (widest(cut) < widest(best) ? cut : best), [name]);
}

/** Something that goes along with a place of the map: where that is, and what it covers around it. */
type Thing = { at: readonly [x: number, y: number]; box: Rect };

/** Whether they lie on each other now or before the names are placed again. */
const meet = ({ at: [x, y], box: one }: Thing, { at: [otherX, otherY], box: other }: Thing) => [1, 2 ** (LOOK / 2), 2 ** LOOK].some((closer) => {
  const [right, down] = [(otherX - x) * closer, (otherY - y) * closer];
  return one.left < right + other.right && right + other.left < one.right && one.top < down + other.bottom && down + other.top < one.bottom;
});

/**
 * Which numbers have their name beside them at this zoom, and on which side. The one with the most buyers comes first, and
 * no name lies on a number, on another name or on the label of the seller's home. `isBelow`: the label hides fewer numbers
 * under its home than above it.
 */
export function layOut({ home, pins, shown, widthOf, zoom }: {
  home: { at: LngLat; width: number } | null;
  pins: Pin[];
  shown: ShownPin[];
  /** Of a name, in pixels. */
  widthOf: (name: string) => number;
  zoom: number;
}): { isBelow: boolean; names: Map<number, Name> } {
  const middle = (at: LngLat) => project({ center: shown[0]?.at ?? at, zoom }, { height: 0, width: 0 }, at);
  const numbers = shown.map((pin) => {
    const half = sizeOf(pin.count) / 2;
    return { at: middle(pin.at), box: { bottom: half, left: -half, right: half, top: -half }, half, pin };
  });
  const taken: Thing[] = [...numbers];

  let isBelow = false;
  if (home) {
    const label = (top: number): Thing => ({ at: middle(home.at), box: { bottom: top + HOME.height, left: -home.width / 2, right: home.width / 2, top } });
    const [above, below] = [label(-HOME.gap - HOME.height), label(HOME.gap)];
    const hides = (one: Thing) => numbers.filter((number) => meet(one, number)).length;
    isBelow = hides(below) < hides(above);
    taken.push(isBelow ? below : above);
  }

  const names = new Map<number, Name>();
  for (const { at, half, pin } of [...numbers].sort((a, b) => b.pin.count - a.pin.count || a.pin.index - b.pin.index)) {
    const lines = linesOf(nameOf(pins, pin, zoom), widthOf);
    const [width, height] = [Math.max(...lines.map(widthOf)) + 2 * NAME.air, lines.length * NAME.line];
    const beside = half + NAME.gap;
    const thing = (left: number, top: number): Thing => ({ at, box: { bottom: top + height, left, right: left + width, top } });
    const places = { above: thing(-width / 2, -beside - height), below: thing(-width / 2, beside), left: thing(-beside - width, -height / 2), right: thing(beside, -height / 2) };
    // With hundreds of numbers, comparing each name with all of them would hold up every zoom.
    const near = taken.filter(({ at: [x, y] }) => Math.abs(y - at[1]) < APART.down && Math.abs(x - at[0]) < APART.right);
    const side = SIDES.find((one) => !near.some((other) => meet(places[one], other))) ?? null;
    if (side) taken.push(places[side]);
    names.set(pin.index, { lines, side });
  }
  return { isBelow, names };
}
