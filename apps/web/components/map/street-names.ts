import type { Name } from "../../lib/map-names";
import type { LngLat } from "../../lib/map-projection";
import type { StreetMap } from "./mapbox";

/** A number on the map and its name. */
export type Mark = Name & { at: LngLat; size: number };

const OURS = "liber-marks";
const NAME_PX = 13;
/** Which side of a name faces its number. */
const ANCHOR = { above: "bottom", below: "top", left: "right", right: "left" } as const;
/** The street map's names of towns and neighborhoods, each with the filter it came with. */
const filters = new WeakMap<StreetMap, [layer: string, filter: unknown][]>();

/**
 * The street map's own names make way: it writes no town that has its name beside a number, and nothing under the numbers.
 * For that every mark is in the map a second time, where nobody sees it but the map keeps its names apart.
 */
export function makeWay(map: StreetMap, marks: Mark[]) {
  let names = filters.get(map);
  if (!names) {
    names = map.getStyle().layers.flatMap(({ id }): [string, unknown][] => (id.startsWith("settlement-") ? [[id, map.getFilter(id)]] : []));
    filters.set(map, names);
    map.addImage(OURS, { data: new Uint8Array(4), height: 1, width: 1 });
    map.addSource(OURS, { data: featuresOf([]), type: "geojson" });
    map.addLayer({
      id: OURS,
      layout: {
        "icon-allow-overlap": true, "icon-image": OURS, "icon-size": ["get", "size"], "text-allow-overlap": true, "text-anchor": ["get", "anchor"],
        "text-field": ["get", "name"], "text-max-width": 100, "text-offset": ["get", "offset"], "text-size": NAME_PX,
      },
      paint: { "icon-opacity": 0, "text-opacity": 0 },
      source: OURS,
      type: "symbol",
    });
  }
  // "Echo Park 90026 +2" is Echo Park to the map.
  const written = marks.flatMap(({ lines, side }) => (side ? [lines.join(" ").replace("/ ", "/").replace(/( \d{5})?( \+\d+)?$/, "").toLowerCase()] : []));
  for (const [layer, filter] of names) map.setFilter(layer, ["all", filter ?? true, ["!", ["in", ["downcase", ["to-string", ["get", "name"]]], ["literal", written]]]]);
  map.getSource(OURS)!.setData(featuresOf(marks));
}

const featuresOf = (marks: Mark[]) => ({
  features: marks.map(({ at, lines, side, size }) => {
    const away = size / 2 / NAME_PX;
    const offset = side === "left" ? [-away, 0] : side === "right" ? [away, 0] : [0, side === "above" ? -away : away];
    return { geometry: { coordinates: at, type: "Point" }, properties: { anchor: ANCHOR[side ?? "below"], name: side ? lines.join("\n") : "", offset, size }, type: "Feature" };
  }),
  type: "FeatureCollection",
});
