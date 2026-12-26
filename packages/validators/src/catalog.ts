/** The fixed lists people choose from. The values are stored; the labels are the only words shown for them. */

export const HOME_TYPES = [
  { label: "House", plural: "houses", value: "HOME" },
  { label: "Condo", plural: "condos", value: "CONDO" },
  { label: "Townhouse", plural: "townhouses", value: "TOWNHOUSE" },
  { label: "Manufactured", plural: "manufactured homes", value: "MANUFACTURED" },
  { label: "Land", plural: "land", value: "LAND" },
] as const;
export type HomeType = (typeof HOME_TYPES)[number]["value"];

export const HOME_CONDITIONS = [
  { label: "Move-in ready", value: "MOVE_IN_READY" },
  { label: "Mild fixer", value: "MILD_FIXER" },
  { label: "Fixer", value: "FIXER" },
] as const;
export type HomeCondition = (typeof HOME_CONDITIONS)[number]["value"];

/** Physical facts of a home only. Nothing about neighbours, schools, religion or families: see docs/PRODUCT.md. */
export const HOME_FEATURES = [
  { label: "Garage", value: "GARAGE" },
  { label: "Off-street parking", value: "PARKING" },
  { label: "Yard", value: "YARD" },
  { label: "Pool", value: "POOL" },
  { label: "Patio or balcony", value: "PATIO" },
  { label: "View", value: "VIEW" },
  { label: "Single story", value: "SINGLE_STORY" },
  { label: "Guest unit (ADU)", value: "ADU" },
  { label: "Fireplace", value: "FIREPLACE" },
  { label: "Central air", value: "CENTRAL_AIR" },
  { label: "In-unit laundry", value: "LAUNDRY" },
  { label: "Elevator", value: "ELEVATOR" },
  { label: "Solar panels", value: "SOLAR" },
  { label: "EV charger", value: "EV_CHARGER" },
] as const;
export type HomeFeature = (typeof HOME_FEATURES)[number]["value"];

export const FINANCING = [
  { label: "Cash", value: "CASH" },
  { label: "Mortgage", value: "CONVENTIONAL" },
  { label: "Other financing", value: "OTHER" },
] as const;
export type Financing = (typeof FINANCING)[number]["value"];

export const TIMELINES = [
  { label: "As soon as possible", value: "ASAP" },
  { label: "Within 3 months", value: "THREE_MONTHS" },
  { label: "Within 6 months", value: "SIX_MONTHS" },
  { label: "Within a year", value: "YEAR" },
  { label: "Flexible", value: "FLEXIBLE" },
] as const;
export type Timeline = (typeof TIMELINES)[number]["value"];

export const BADGES = [
  { label: "Pre-approved", value: "PRE_APPROVED" },
  { label: "Verified funds", value: "VERIFIED_FUNDS" },
  { label: "Verified identity", value: "VERIFIED_IDENTITY" },
] as const;
export type Badge = (typeof BADGES)[number]["value"];

type Entry = { readonly label: string; readonly value: string };

/** The stored values of a list, for z.enum(). */
export function valuesOf<const T extends readonly Entry[]>(list: T) {
  return list.map((entry) => entry.value) as unknown as readonly [T[number]["value"], ...T[number]["value"][]];
}

/** The words for a stored value, or an empty string for one the list does not know. */
export function labelOf(list: readonly Entry[], value: string | null | undefined) {
  return list.find((entry) => entry.value === value)?.label ?? "";
}

/** The most areas one buyer can name. */
export const MAX_AREAS = 5;
/** What a buyer may ask for or a home may have; used by forms, filters and their checks. */
export const LIMITS = { baths: 20, beds: 20, feet: 100_000, hoa: 100_000, lot: 100_000_000, parking: 50, price: 100_000_000, stories: 100, year: { max: 2100, min: 1800 } } as const;
