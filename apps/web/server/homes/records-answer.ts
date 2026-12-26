import { describes, LIMITS, SMALLEST_HOME, SQFT_PER_ACRE, type HomeType } from "@liber/validators";

/** What public records say about a home. Only what they really say: everything else is missing. */
export type HomeRecord = {
  facts: Partial<Record<"bathrooms" | "bedrooms" | "lotSize" | "parkingSpaces" | "squareFeet" | "stories" | "yearBuilt", number>>;
  id: string;
};

/** An address without a record is an ordinary answer, although it can come with the number of an error. */
export const foundNothing = (body: unknown) => /without ?result/i.test(String(part(lower(body), "status").msg ?? ""));

/** One answer as facts. Their field names change between capital and small letters, so only the letters count. */
export function recordOf(body: unknown, type: HomeType): HomeRecord | null {
  const found = lower(body);
  const [home] = Array.isArray(found.property) ? found.property as Fields[] : [];
  if (!home) return null;
  const [building, lot] = [part(home, "building"), part(home, "lot")];
  const [parking, rooms, size, storeys] = [part(building, "parking"), part(building, "rooms"), part(building, "size"), part(building, "summary")];
  const id = part(home, "identifier").attomid ?? part(home, "identifier").id;
  if (!id) return null;

  const within = (value: unknown, max: number, { min = 1, step = 1 } = {}) => {
    const number = Math.round(Number(value) / step) * step;
    return value !== null && value !== "" && number >= min && number <= max ? number : undefined;
  };
  const [full, half] = [Number(rooms.bathsfull) || 0, Number(rooms.bathshalf) || 0];
  const has = describes(type);
  const facts: { [Fact in keyof HomeRecord["facts"]]: number | undefined } = {
    ...(has.rooms ? {
      bathrooms: within(full ? full + half / 2 : rooms.bathstotal, LIMITS.baths, { min: 0.5, step: 0.5 }),
      bedrooms: within(rooms.beds, LIMITS.beds),
      parkingSpaces: within(parking.prkgspaces, LIMITS.parking),
      squareFeet: within(size.livingsize || size.universalsize, LIMITS.feet, { min: SMALLEST_HOME }),
      stories: within(storeys.levels, LIMITS.stories),
      yearBuilt: within(part(home, "summary").yearbuilt, new Date().getFullYear(), { min: LIMITS.year.min }),
    } : {}),
    lotSize: has.lot ? within(lot.lotsize2, LIMITS.lot) ?? within(Number(lot.lotsize1) * SQFT_PER_ACRE, LIMITS.lot) : undefined,
  };
  return { facts: Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined)), id: String(id) };
}

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const part = (fields: Fields, name: string): Fields => (isFields(fields[name]) ? fields[name] : {});

function lower(value: unknown): Fields {
  const read = (inner: unknown): unknown => (Array.isArray(inner) ? inner.map(read) : isFields(inner) ? lower(inner) : inner);
  return isFields(value) ? Object.fromEntries(Object.entries(value).map(([name, inner]) => [name.toLowerCase(), read(inner)])) : {};
}
