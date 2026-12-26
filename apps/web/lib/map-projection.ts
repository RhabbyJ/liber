import type { MapBox } from "@liber/validators";

// Web Mercator, the way every web map draws the world: a square from 0 to 1, north at the top.

export type LngLat = [lng: number, lat: number];
export type Size = { height: number; width: number };
export type Camera = { center: LngLat; zoom: number };
/** A part of the map, in pixels from its top left corner. */
export type Rect = { bottom: number; left: number; right: number; top: number };
/** Pixels left free at each edge. */
export type Margin = Rect;

/** The world is this wide at zoom 0. */
const WORLD = 512;
export const scaleAt = (zoom: number) => WORLD * 2 ** zoom;

export function toWorld([lng, lat]: LngLat): [x: number, y: number] {
  const sin = Math.sin((lat * Math.PI) / 180);
  return [(lng + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
}

export function toLngLat([x, y]: [x: number, y: number]): LngLat {
  return [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI];
}

/** Where a place stands on a map of this size, in pixels from its top left corner. */
export function project({ center, zoom }: Camera, { height, width }: Size, at: LngLat): [left: number, top: number] {
  const scale = scaleAt(zoom);
  const [x, y] = toWorld(at);
  const [middleX, middleY] = toWorld(center);
  return [(x - middleX) * scale + width / 2, (y - middleY) * scale + height / 2];
}

/** The place under a pixel. */
export function unproject({ center, zoom }: Camera, { height, width }: Size, [left, top]: [left: number, top: number]): LngLat {
  const scale = scaleAt(zoom);
  const [middleX, middleY] = toWorld(center);
  return toLngLat([middleX + (left - width / 2) / scale, middleY + (top - height / 2) / scale]);
}

/** West, south, east and north of what is shown. */
export function boxOf(camera: Camera, size: Size): MapBox {
  const [west, north] = unproject(camera, size, [0, 0]);
  const [east, south] = unproject(camera, size, [size.width, size.height]);
  return [west, south, east, north];
}

/** The closest look that shows the whole box, with this much left free at the edges: at most half of a very small map. */
export function fit(box: MapBox, size: Size, { margin = NO_MARGIN, maxZoom }: { margin?: Margin; maxZoom: number }): Camera {
  const { center, free: [wide, high], height, shift: [aside, down], width } = placed(box, size, margin);
  const zoom = Math.min(Math.log2(wide / WORLD / width), Math.log2(high / WORLD / height), maxZoom);
  return { center: toLngLat([center[0] - aside / scaleAt(zoom), center[1] - down / scaleAt(zoom)]), zoom };
}

const NO_MARGIN: Margin = { bottom: 0, left: 0, right: 0, top: 0 };

/** A box in units of the world, and the free part of the map it goes into: how large that is, and how far from the middle. */
function placed([west, south, east, north]: MapBox, size: Size, { bottom, left, right, top }: Margin) {
  const [x, y] = toWorld([west, north]);
  const [toX, toY] = toWorld([east, south]);
  const [across, along] = [Math.min(1, size.width / 2 / (left + right || 1)), Math.min(1, size.height / 2 / (top + bottom || 1))];
  return {
    center: [(x + toX) / 2, (y + toY) / 2] as const,
    free: [size.width - (left + right) * across, size.height - (top + bottom) * along] as const,
    height: toY - y, shift: [((left - right) * across) / 2, ((top - bottom) * along) / 2] as const, width: toX - x,
  };
}

/** What a number needs around its middle: half of the largest one with some air, and below it its name. */
const REACH = { down: 42, side: 28 };
/** So far out it looks for a better place, and in such steps. */
const OUT = { most: 1.6, step: 0.1 };

/**
 * The same, but none of these numbers lies under a button: `over` is where the buttons are, `numbers` where the numbers
 * stand at a zoom. The box moves a little inside the free part, and only gets smaller when there is no other way.
 */
export function fitClear(box: MapBox, size: Size, { margin = NO_MARGIN, maxZoom, numbers, over }: { margin?: Margin; maxZoom: number; numbers: (zoom: number) => LngLat[]; over: Rect[] }): Camera {
  const best = fit(box, size, { margin, maxZoom });
  const { free, height, width } = placed(box, size, margin);
  for (let out = 0; out <= OUT.most; out += OUT.step) {
    const zoom = best.zoom - out;
    const { center } = fit(box, size, { margin, maxZoom: zoom });
    const middles = numbers(zoom).map((at) => project({ center, zoom }, size, at));
    const isClear = ([aside, down]: readonly [number, number]) => middles.every(([x, y]) => over.every(({ bottom, left, right, top }) =>
      x + aside <= left - REACH.side || x + aside >= right + REACH.side || y + down <= top - REACH.down || y + down >= bottom + REACH.side));
    const shift = shifts((free[0] - width * scaleAt(zoom)) / 2, (free[1] - height * scaleAt(zoom)) / 2).find(isClear);
    if (!shift) continue;
    const [x, y] = toWorld(center);
    return { center: toLngLat([x - shift[0] / scaleAt(zoom), y - shift[1] / scaleAt(zoom)]), zoom };
  }
  return best;
}

/** Where a box can go that has this much room on each side, the smallest move first. */
function shifts(aside: number, down: number) {
  const steps = (room: number) => { const most = Math.max(0, room); return [0, 0.25, 0.5, 0.75, 1].flatMap((part) => (part ? [part * most, -part * most] : [0])); };
  return steps(aside).flatMap((x) => steps(down).map((y) => [x, y] as const)).sort((one, other) => Math.hypot(...one) - Math.hypot(...other));
}

/** Closer or further away while the place under this pixel stays where it is. */
export function zoomAround(camera: Camera, size: Size, zoom: number, [left, top]: [left: number, top: number]): Camera {
  const [x, y] = toWorld(unproject(camera, size, [left, top]));
  const scale = scaleAt(zoom);
  return { center: toLngLat([x - (left - size.width / 2) / scale, y - (top - size.height / 2) / scale]), zoom };
}
