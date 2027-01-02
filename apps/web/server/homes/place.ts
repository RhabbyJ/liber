import { Prisma, type prisma } from "@liber/db";
import { plainText } from "../../lib/area-search";
import { capitalized, cityOf, readAddress, tidyStreet } from "../../lib/property-address-text";
import { areaCatalogue } from "../areas/catalogue";
import { invalid } from "../core/errors";
import { findAddresses } from "./address";

/** An address the way a home stores it. */
export type Place = { addressLine1: string; addressLine2: string | null; city: string; state: "CA"; zip: string };
export type Typed = { city: string | null; street: string; unit: string | null; zip: string };
/** With its place on the map, when that is known. `locatedAt` says when the lookup has answered, also when it knew none; it is null while nobody could be asked. */
type Located = Place & { lat: Prisma.Decimal | number | null; lng: Prisma.Decimal | number | null; locatedAt: Date | null };

const wrong = (field: keyof Typed, message: string) => invalid(message, { [field]: message });

/** Checks a typed address without asking anybody. */
export async function placeOf({ city, street, unit, zip }: Typed): Promise<Place> {
  const { areas, search } = await areaCatalogue();
  const area = areas.find(({ name, type }) => type === "zip" && name === zip);
  if (!area) throw wrong("zip", "LiberDoor only covers Los Angeles County.");
  // "LA" is Los Angeles, "playa del rey" is Playa del Rey. A place that is not in the list keeps the name that was typed.
  const named = (name: string) => search(name).hits.find(({ area: { type }, match, part }) => match === "exact" && !part && (type === "city" || type === "neighborhood"))?.area.name ?? capitalized(name);
  const town = city ? named(city) : cityOf(area, areas);

  // A street that only says again what the other boxes say is cut. One that says something else is not a street.
  const line = readAddress(street, town);
  const again = (!line.city || plainText(named(line.city)) === plainText(town)) && (!line.zip || line.zip === zip) && (!line.unit || !unit || line.unit === unit);
  if (!again && street.includes(",")) throw wrong("street", "Enter only the street here, like 1200 Oak St.");
  return { addressLine1: tidyStreet(again ? line.street : street), addressLine2: unit ?? ((again && line.unit) || null), city: town, state: "CA", zip };
}

/**
 * Where it lies on the map and how it is really written, when the lookup knows exactly this address. Otherwise it has
 * no position and counts for its ZIP code: a guess would show the wrong buyers. While the lookup is down nobody waits
 * for it; positions.ts asks again.
 */
export async function locate(place: Place): Promise<Located> {
  const hits = await findAddresses(`${place.addressLine1}, ${place.city}, CA ${place.zip}`, { keep: true }).catch(() => null);
  if (!hits) return { ...place, lat: null, lng: null, locatedAt: null };
  const written = (street: string) => plainText(tidyStreet(street));
  const hit = hits.find(({ line1, zip }) => zip === place.zip && written(line1) === written(place.addressLine1));
  return { ...place, ...(hit && { addressLine1: hit.line1, city: hit.city }), lat: hit?.lat ?? null, lng: hit?.lng ?? null, locatedAt: new Date() };
}

const keyOf = ({ addressLine1, addressLine2, city, state, zip }: Place) => Prisma.sql`app_private.address_key(${addressLine1}, ${addressLine2}, ${city}, ${state}, ${zip})`;

/** Whether a home has this address already, however it is written. */
export async function isSameAddress(client: Pick<typeof prisma, "$queryRaw">, place: Place, { addressFingerprint }: { addressFingerprint: string | null }) {
  const [{ same }] = await client.$queryRaw<[{ same: boolean }]>`SELECT coalesce(${keyOf(place)} = ${addressFingerprint}, false) AS same`;
  return same;
}

/** Whether two people who write differently mean the same address, the unit included. */
export async function isSamePlace(client: Pick<typeof prisma, "$queryRaw">, one: Place, other: Place) {
  const [{ same }] = await client.$queryRaw<[{ same: boolean }]>`SELECT coalesce(${keyOf(one)} = ${keyOf(other)}, false) AS same`;
  return same;
}

/**
 * This seller's home with the same address, however it was typed. One on the list goes before an archived one. `added`:
 * a moment ago, so the seller has just pressed the button twice, or the first answer got lost.
 */
export async function sameHome(client: Pick<typeof prisma, "$queryRaw">, sellerId: string, place: Place, except = "") {
  const [home] = await client.$queryRaw<{ added: boolean; archived: boolean; id: string }[]>`
    SELECT home.id, home."archivedAt" IS NOT NULL AS archived, home."createdAt" > timezone('utc', now()) - interval '2 minutes' AS added FROM public."SellerProperty" home
    WHERE home."ownerUserId" = ${sellerId}::uuid AND home.id <> ${except}
      AND home."addressFingerprint" = ${keyOf(place)}
    ORDER BY home."archivedAt" IS NOT NULL, home."createdAt" DESC LIMIT 1`;
  return home ?? null;
}
