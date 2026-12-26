import type { MapBox } from "@liber/validators";
import { COUNTY } from "../../lib/map-county";
import { scaleAt, toWorld, type LngLat } from "../../lib/map-projection";
import type { Outline } from "../../server/areas/outline";
import type { StreetMap } from "./mapbox";

const kept = new Map<string, Promise<Outline>>();

/** The browser keeps the file by its version; this only saves asking for it twice at the same time. */
export function loadOutline(slug: string, version: string) {
  const path = `/api/areas/${slug}/outline/${version}`;
  const known = kept.get(path);
  if (known) return known;
  const asked = fetch(path).then((response) => {
    if (!response.ok) throw new Error(`The outline answered ${response.status}.`);
    return response.json() as Promise<Outline>;
  });
  asked.catch(() => kept.delete(path));
  kept.set(path, asked);
  return asked;
}

/** Longitude and latitude in the units of the county's own drawing. */
function step(at: LngLat): [x: number, y: number] {
  const [x, y] = toWorld(at);
  return [(x - COUNTY.origin[0]) / COUNTY.step, (y - COUNTY.origin[1]) / COUNTY.step];
}
const short = (value: number) => Number(value.toFixed(2));

export const drawingOf = ({ coordinates }: Outline) =>
  coordinates.flat().map((ring) => `M${ring.map((at) => step(at).map(short).join(" ")).join("L")}Z`).join("");

/** The part of the drawing that shows this box. `maxZoom`: a small box with as much around it as a map of 600 pixels shows from there. */
export function viewBoxOf([west, south, east, north]: MapBox, maxZoom = Number.POSITIVE_INFINITY) {
  const [[left, top], [right, bottom]] = [step([west, north]), step([east, south])];
  const least = 600 / scaleAt(maxZoom) / COUNTY.step;
  const [width, height] = [Math.max(right - left, least), Math.max(bottom - top, least)];
  return [(left + right - width) / 2, (top + bottom - height) / 2, width, height].map(short).join(" ");
}

const WORLD: LngLat[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
const NOTHING = { features: [], type: "FeatureCollection" };
/** Icons for shops, stations and airports only hide the pins. */
const NOISE = /poi-label|transit-label|airport-label/;

/** Draws the place on the street map, or takes it away: the land around it a little darker, all of it under the names. */
export function outlineStreets(map: StreetMap, outline: Outline | null, colors: { around: string; line: string }) {
  const around = outline ? { coordinates: [[WORLD, ...outline.coordinates.map(([outer]) => outer)], ...outline.coordinates.flatMap(([, ...holes]) => holes.map((hole) => [hole]))], type: "MultiPolygon" } : NOTHING;
  const sources = { "liber-around": around, "liber-outline": outline ?? NOTHING };
  if (map.getSource("liber-outline")) {
    for (const [id, data] of Object.entries(sources)) map.getSource(id)!.setData(data);
    return;
  }
  for (const [id, data] of Object.entries(sources)) map.addSource(id, { data, type: "geojson" });
  const { layers } = map.getStyle();
  const lastShape = layers.map(({ type }) => type !== "symbol" && type !== "sky").lastIndexOf(true);
  const names = layers.slice(lastShape + 1).find(({ type }) => type === "symbol")?.id;
  const line = (id: string, color: string, near: number, close: number) => ({
    id, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": ["interpolate", ["linear"], ["zoom"], 9, near, 14, close] },
    source: "liber-outline", type: "line",
  });
  map.addLayer({ id: "liber-around", paint: { "fill-color": colors.around, "fill-opacity": 0.12 }, source: "liber-around", type: "fill" }, names);
  map.addLayer(line("liber-casing", "#fff", 5, 7), names);
  map.addLayer(line("liber-line", colors.line, 2.5, 3.5), names);
}

/** Land, water and roads a few shades paler than Mapbox paints them, so that the green numbers are the strongest thing there. */
const LAND = "hsl(240, 14%, 96%)";
const PARK = "hsl(112, 26%, 89%)";
const PALE: Record<string, [property: string, value: unknown][]> = {
  land: [["background-color", LAND]],
  "land-structure-line": [["line-color", LAND]],
  "land-structure-polygon": [["fill-color", LAND]],
  landcover: [["fill-color", "hsl(112, 24%, 90%)"]],
  landuse: [["fill-color", ["match", ["get", "class"], ["wood", "scrub", "grass", "park", "pitch", "cemetery", "agriculture", "special_use_area_grade"], PARK, "hospital", "hsl(350, 40%, 95%)", "hsl(240, 12%, 94%)"]]],
  "national-park": [["fill-color", PARK]],
  "road-major-link": [["line-color", "hsl(42, 74%, 84%)"]],
  "road-motorway-trunk": [["line-color", ["match", ["get", "class"], "motorway", "hsl(40, 78%, 80%)", "trunk", "hsl(46, 74%, 83%)", "hsl(0, 0%, 100%)"]]],
  water: [["fill-color", "hsl(204, 58%, 86%)"]],
  "water-shadow": [["fill-color", "hsl(204, 46%, 82%)"]],
  waterway: [["line-color", "hsl(204, 58%, 86%)"]],
  "waterway-shadow": [["line-color", "hsl(204, 46%, 82%)"]],
};

export function quietStreets(map: StreetMap) {
  for (const { id } of map.getStyle().layers) {
    if (NOISE.test(id)) map.setLayoutProperty(id, "visibility", "none");
    // Bridges and tunnels are painted like the road that leads to them.
    for (const [property, value] of PALE[id.replace(/^(bridge|tunnel)-/, "road-")] ?? []) map.setPaintProperty(id, property, value);
  }
}
