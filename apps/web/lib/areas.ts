import { createAreaIndex, namesIn } from "./area-search";

/** A place LiberDoor covers. The whole list goes to the browser once, so it carries only what people see or type. */
export type Area = {
  /** West, south, east, north. */
  box: [number, number, number, number];
  /** The city a neighborhood lies in. For a ZIP code, what is there: "Echo Park and Silver Lake". */
  city: string | null;
  /** Longitude, latitude. */
  center: [number, number];
  /** "Pasadena", "Eagle Rock", "91104" */
  name: string;
  /** Names of only a part of it, such as "valencia" for Santa Clarita. For a ZIP code every name is one. */
  parts?: string[];
  /** The version of its outline. */
  shape: string | null;
  slug: string;
  /** Other names for all of it, such as "weho". */
  terms: string[];
  type: "city" | "neighborhood" | "region" | "zip";
  /** The larger places it lies in, by slug. All of them lie in the county, so that one is left out. */
  within?: string[];
};

/** The region that is everything LiberDoor covers. */
export const COUNTY = "los-angeles-county";
const COUNTY_NAME = "Los Angeles County";

/**
 * The name of a city, a neighborhood or a region that the county also gives to the land beside it, which belongs to no
 * city. Most of Valencia, Saugus, Newhall and Canyon Country is part of Santa Clarita.
 */
const ALSO_UNINCORPORATED = new Set([
  "Angeles National Forest", "Arcadia", "Azusa", "Canyon Country", "Cerritos", "Claremont", "Covina", "Del Rey", "Duarte", "El Monte", "Florence-Firestone",
  "Glendora", "Harbor Gateway", "Hawthorne", "La Habra Heights", "La Verne", "Lakewood", "Long Beach", "Lynwood", "Miracle Mile", "Monrovia", "Newhall",
  "Palmdale", "Palos Verdes Peninsula", "Pomona", "Saugus", "South El Monte", "Valencia", "Walnut", "West LA", "Whittier",
]);
/** Names that say nothing without their city. */
const IN_SEVERAL_CITIES = new Set(["Central", "Downtown", "Eastside", "Southeast", "Westside"]);

/** Names the county's list writes in another way than the signs in the street and the map. */
const SPELLED: Record<string, string> = {
  "Covina (Charter Oak)": "Charter Oak", "La Canada Flintridge": "La Cañada Flintridge", "Mid-city": "Mid-City", "Playa Del Rey": "Playa del Rey", Silverlake: "Silver Lake",
  "St Elmo Village": "St. Elmo Village", "View Park/Windsor Hills": "View Park-Windsor Hills", "West Whittier/Los Nietos": "West Whittier-Los Nietos",
};

/** What people call a place. The county writes "Acton (Unincorporated)". Every name is different: a test checks it. */
export function areaName({ city, label }: { city: string | null; label: string }) {
  const written = label.replace(/ \(Unincorporated\)$/, "");
  const name = SPELLED[written] ?? written;
  if (name === "Central" && city === "Los Angeles") return "Central Avenue"; // the blocks around it, not Central LA
  if (written !== label && ALSO_UNINCORPORATED.has(name)) return `Unincorporated ${name}`;
  return city && IN_SEVERAL_CITIES.has(name) ? `${name} ${city}` : name;
}

/**
 * A place among a buyer's wishes, where a bare number says little: "Echo Park 90026", "Anywhere in Los Angeles County".
 * Everything else has its usual name.
 */
export function wishName({ city, label }: { city: string | null; label: string }) {
  if (label === COUNTY_NAME) return `Anywhere in ${COUNTY_NAME}`;
  if (!/^\d{5}$/.test(label)) return areaName({ city, label });
  const [near] = namesIn(city);
  return near ? `${near} ${label}` : label;
}

/** The small line under a name: "City", "Neighborhood in Los Angeles", "ZIP code in Echo Park and Silver Lake". */
export function areaContext({ city, name, type }: Pick<Area, "city" | "type"> & { name?: string }) {
  if (type === "city") return "City";
  if (type === "region") return name === COUNTY_NAME ? "Everything on LiberDoor" : "Region";
  if (type === "neighborhood") return city ? `Neighborhood in ${city}` : "Community";
  return city ? `ZIP code in ${city}` : "ZIP code";
}

/** A place in the middle of a sentence: "in the San Fernando Valley", "in Pasadena", "in Westside LA". */
export const areaInText = ({ name, type }: Pick<Area, "name" | "type">) => (type === "region" && !/ (LA|County)$/.test(name) ? `the ${name}` : name);

/** Where a part of a place is, for somebody who typed its name: "Belmont Shore is in 90803, Long Beach." */
export function partInText(part: string, area: Pick<Area, "city" | "name" | "type">) {
  const city = area.type === "zip" && area.city && !area.city.includes(part) ? `, ${area.city}` : "";
  return `${part} is in ${areaInText(area)}${city}.`;
}

/** Whether all of a place lies in another one. */
export const liesIn = (place: Pick<Area, "slug" | "within">, other: string) => place.slug !== other && (other === COUNTY || Boolean(place.within?.includes(other)));

/** The larger places somebody can name and mean this one too, the county among them. A ZIP code is no larger place to anybody, even where its outline is. */
export const placesAround = ({ slug, within = [] }: Pick<Area, "slug" | "within">) => [...within.filter((larger) => !/^\d{5}$/.test(larger)), COUNTY].filter((larger) => larger !== slug);

/** The list as it travels: rows instead of objects, a third of the size. */
type AreaRow = [
  slug: string, name: string, type: keyof typeof TYPES, city: string | null, numbers: number[], shape: string | null, terms: string[], parts?: string[], within?: string[],
];

export const packArea = ({ box, center, city, name, parts = [], shape, slug, terms, type, within = [] }: Area): AreaRow =>
  [slug, name, type[0] as keyof typeof TYPES, city, [...center, ...box].map((value) => Math.round(value * 1e5) / 1e5), shape, terms, parts, within];

const TYPES = { c: "city", n: "neighborhood", r: "region", z: "zip" } as const;
/** Browsers keep the list for a while, so it can be one from before the last two were there. */
export const unpackArea = ([slug, name, type, city, [lng, lat, west, south, east, north], shape, terms, parts = [], within = []]: AreaRow): Area =>
  ({ box: [west!, south!, east!, north!], center: [lng!, lat!], city, name, parts, shape, slug, terms, type: TYPES[type], within });

export type AreaList = { areas: Area[]; bySlug: Map<string, Area>; search: ReturnType<typeof createAreaIndex> };

let loading: Promise<AreaList> | null = null;

/** Every place, loaded once per visit and searched in the browser, so suggestions appear while typing. */
export function loadAreas(): Promise<AreaList> {
  loading ??= fetch("/api/areas", { signal: AbortSignal.timeout(15_000) })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Areas answered ${response.status}.`);
      const areas = ((await response.json()) as { areas: AreaRow[] }).areas.map(unpackArea);
      return { areas, bySlug: new Map(areas.map((area) => [area.slug, area])), search: createAreaIndex(areas) };
    })
    .catch((error: unknown) => {
      loading = null; // The next try asks again.
      throw error;
    });
  return loading;
}
