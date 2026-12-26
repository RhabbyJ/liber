import type { Prisma } from "@liber/db";
import {
  HOME_CONDITIONS, HOME_FEATURES, HOME_TYPES, labelOf, type HomeFeature, type HomeType,
} from "@liber/validators";
import type { HomeFacts, HomePhoto } from "../../lib/home-facts";

/** What homeFacts() reads. Photos are in the order the seller chose; the first one is the cover. */
export const homeSelect = {
  addressLine1: true, addressLine2: true, archivedAt: true, bathrooms: true, bedrooms: true, changedAt: true, city: true, condition: true, description: true,
  features: true, hoaMonthly: true, id: true, identityVersion: true, lat: true, lng: true, lotSize: true, ownershipVerificationStatus: true, parkingSpaces: true, price: true,
  propertyType: true, squareFeet: true, state: true, stories: true, testApprovedVersion: true, yearBuilt: true, zip: true,
  images: {
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { caption: true, height: true, id: true, placeholder: true, propertyIdentityVersion: true, width: true, widths: true },
  },
} as const satisfies Prisma.SellerPropertySelect;
export type HomeRow = Prisma.SellerPropertyGetPayload<{ select: typeof homeSelect }>;

export function homeFacts(home: HomeRow): HomeFacts {
  const [lng, lat] = [numberOf(home.lng), numberOf(home.lat)];
  return {
    address: streetLine(home),
    at: lng !== null && lat !== null ? [lng, lat] : null,
    baths: numberOf(home.bathrooms),
    beds: home.bedrooms,
    city: home.city,
    condition: home.condition,
    description: home.description?.trim() || null,
    features: knownFeatures(home.features),
    hoaMonthly: numberOf(home.hoaMonthly),
    id: home.id,
    isTest: home.testApprovedVersion === home.identityVersion && home.ownershipVerificationStatus !== "APPROVED",
    lotSize: home.lotSize,
    name: homeName(home),
    parkingSpaces: home.parkingSpaces,
    photos: currentPhotos(home),
    price: numberOf(home.price),
    squareFeet: home.squareFeet,
    state: home.state,
    stories: home.stories,
    type: home.propertyType,
    updatedAt: home.changedAt.toISOString(),
    yearBuilt: home.yearBuilt,
    zip: home.zip,
  };
}

/** Photos of an earlier address do not show this home. */
function currentPhotos(home: HomeRow): HomePhoto[] {
  return home.images.filter((image) => image.propertyIdentityVersion === home.identityVersion).map(photoFacts);
}

export function photoFacts({ caption, height, id, placeholder, width, widths }: Omit<HomeRow["images"][number], "propertyIdentityVersion">): HomePhoto {
  return { caption, height, id, placeholder, width, widths };
}

/**
 * A home as it was when an invite or a letter was sent. Which side of a deal sees this instead of today's: homeFor() in invites/home.ts.
 * Snapshots from before 2026-12 hold labels and free text where newer ones hold codes, so nothing in them is taken for granted.
 */
export function homeFromSnapshot(id: string, snapshot: unknown): HomeFacts {
  const saved = (snapshot && typeof snapshot === "object" ? snapshot : {}) as Record<string, unknown>;
  const text = (key: string) => (typeof saved[key] === "string" && saved[key].trim() ? saved[key].trim() : null);
  const type = HOME_TYPES.find(({ value }) => value === saved.propertyType)?.value ?? "HOME";
  const place = { addressLine1: text("addressLine1") ?? text("location"), addressLine2: text("addressLine2"), city: text("city"), propertyType: type };
  return {
    address: streetLine(place),
    at: null,
    baths: numberOf(saved.bathrooms),
    beds: numberOf(saved.bedrooms),
    city: place.city,
    condition: HOME_CONDITIONS.find(({ label, value }) => value === saved.condition || label === saved.condition)?.value ?? null,
    description: null,
    features: knownFeatures(Array.isArray(saved.features) ? saved.features : []),
    hoaMonthly: numberOf(saved.hoaMonthly),
    id,
    isPast: true,
    isTest: false,
    lotSize: numberOf(saved.lotSize),
    name: homeName(place),
    parkingSpaces: numberOf(saved.parkingSpaces),
    photos: [],
    price: numberOf(saved.price) || null, // 0 stood for none
    squareFeet: numberOf(saved.squareFeet),
    state: text("state"),
    stories: numberOf(saved.stories),
    type,
    yearBuilt: numberOf(saved.yearBuilt),
    zip: text("zip"),
  };
}

type Place = { addressLine1: string | null; addressLine2: string | null; city: string | null; propertyType: HomeType };

/** "1248 Sample Grove Ave, Unit 4", or "Condo in Burbank" for a home without an address yet. */
export function homeName(home: Place) {
  const label = labelOf(HOME_TYPES, home.propertyType);
  return streetLine(home) ?? (home.city?.trim() ? `${label} in ${home.city.trim()}` : label);
}

function streetLine({ addressLine1, addressLine2 }: Pick<Place, "addressLine1" | "addressLine2">) {
  const street = addressLine1?.trim();
  if (!street) return null;
  const unit = addressLine2?.trim();
  return unit ? `${street}, ${unit}` : street;
}

export function knownFeatures(features: unknown[]): HomeFeature[] {
  return HOME_FEATURES.map(({ value }) => value).filter((value) => features.includes(value));
}

/** Money and half baths come from the database as decimals. */
export function numberOf(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

