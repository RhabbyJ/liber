/** What the filters were called while the search had a page of its own, and what they are called now. The old map knew `area`. */
const NAMES = {
  amenities: "features", area: "area", badges: "badges", bathrooms: "baths", bedrooms: "beds", budgetMax: "price", budgetMin: "price", condition: "condition", propertySubtype: "type",
  serviceArea: "area", squareFeet: "sqft",
} as const;
type Params = Record<string, string | string[] | undefined>;

/** Links from then still work: the same search at its address of today. */
export function fromOldAddress(params: Params) {
  const next = new URLSearchParams();
  for (const [before, now] of Object.entries(NAMES)) {
    const value = [params[before] ?? []].flat().join(",");
    if (value) next.set(now, value.slice(0, 400));
  }
  return next.size ? `/?${next.toString().replaceAll("%2C", ",")}` : "/";
}

/** Whether an address is from then. The names that did not change say nothing. */
export const isOldAddress = (params: Params) => params.market !== undefined || Object.entries(NAMES).some(([before, now]) => before !== now && params[before] !== undefined);
