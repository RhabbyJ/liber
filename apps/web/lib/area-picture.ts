import type { LngLat } from "./map-projection";

/** In CSS pixels. The cards cut it to their own shape. */
const PICTURE = { height: 168, width: 400 };
/** From this many degrees between north and south, Mapbox would show the orange land of its pictures from far out in space. Asked for a larger picture it takes the closer ones. */
const FAR = 0.7;

/** The rings of a place, the outer line of each of its parts. */
export type Rings = LngLat[][];

/** The address of the picture on a buyer's card, or null without a place. The same places always give the same address. */
export const areaPicture = (areas: { slug: string }[]) => (areas.length ? `/api/areas/picture?of=${areas.map(({ slug }) => slug).sort().join(",")}` : null);

/** Google's way to write a line in few letters, which Mapbox reads: https://developers.google.com/maps/documentation/utilities/polylinealgorithm */
export function polyline(ring: LngLat[]) {
  let [text, lastLat, lastLng] = ["", 0, 0];
  const write = (step: number) => {
    let rest = step < 0 ? ~(step << 1) : step << 1;
    for (; rest >= 0x20; rest >>= 5) text += String.fromCharCode((0x20 | (rest & 0x1f)) + 63);
    text += String.fromCharCode(rest + 63);
  };
  for (const at of ring) {
    const [lng, lat] = at.map((value) => Math.round(value * 1e5)) as [number, number];
    write(lat - lastLat);
    write(lng - lastLng);
    [lastLat, lastLng] = [lat, lng];
  }
  return text;
}

/**
 * The land from above with these places on it in LiberDoor's green, from Mapbox. Without names and roads: the card says
 * the names, and at this size roads only make noise. Room is left above for what the card writes there. The picture says
 * nothing about who made it, so the page has to (`PictureCredit`).
 */
export function aerialPicture(places: Rings[], token: string) {
  const north = places.flat(2).map(([, lat]) => lat);
  const sharp = Math.max(...north) - Math.min(...north) > FAR ? 3 : 2;
  const shapes = places.flat().map((ring) => `path-${2.5 * sharp}+ffffff-1+5bb43f-0.5(${encodeURIComponent(polyline(ring))})`);
  return `https://api.mapbox.com/styles/v1/mapbox/satellite-v9/static/${shapes.join(",")}/auto/${PICTURE.width * sharp}x${PICTURE.height * sharp}`
    + `?padding=${[48, 44, 16, 44].map((side) => side * sharp).join(",")}&attribution=false&logo=false&access_token=${encodeURIComponent(token)}`;
}
