import type { HomeFacts } from "./home-facts";
import { placeText } from "./home-text";

type Place = Pick<HomeFacts, "address" | "city" | "state" | "zip">;

const placeQuery = (home: Place) => encodeURIComponent([home.address, placeText(home)].filter(Boolean).join(", "));

/** The home in the map app of whoever presses it. Null while it has no street address. */
export const mapHref = (home: Place) => (home.address ? `https://www.google.com/maps/search/?api=1&query=${placeQuery(home)}` : null);

/** The way there. */
export const directionsHref = (home: Place) => (home.address ? `https://www.google.com/maps/dir/?api=1&destination=${placeQuery(home)}` : null);

const ZOOM = 14.5;

/**
 * A picture of the streets around a position, with a pin on it, in CSS pixels and twice as sharp. Show it whole and in
 * its own shape: Mapbox wants its name and the map's authors to stay on it. Null without a key for the map.
 */
export function streetPicture([lng, lat]: readonly [number, number], { height, width }: { height: number; width: number }) {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (!token) return null;
  const at = `${lng.toFixed(6)},${lat.toFixed(6)}`;
  return `https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/pin-l+78c457(${at})/${at},${ZOOM},0/${width}x${height}@2x?access_token=${encodeURIComponent(token)}`;
}
