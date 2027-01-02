import { prisma } from "@liber/db";
import { withWholeNumber } from "@liber/validators";
import { plainText } from "../../lib/area-search";
import { looksLikeAddress, readAddress, shortStreet } from "../../lib/property-address-text";
import { areaCatalogue } from "../areas/catalogue";
import { AppError } from "../core/errors";
import { count } from "../core/limit";
import { reportError } from "../core/report";

type AddressHit = {
  city: string;
  /** One line as people write it: "1200 Oak St, Pasadena, CA 91104". */
  label: string;
  lat: number;
  line1: string;
  lng: number;
  zip: string;
};

const MOST = 6;
/** Every lookup costs money, so there is a ceiling for one day, whoever asks. */
const DAILY = { max: 3_000, name: "address-lookup", per: 86_400 };
/** Guests only get a part of it, so that they can never keep sellers from adding their homes. */
const GUESTS = { max: 1_000, name: "address-lookup-guests", per: 86_400 };
const FRESH_MS = 10 * 60_000;
const MOST_KEPT = 500;
const kept = new Map<string, { at: number; hits: Promise<AddressHit[]> }>();

/**
 * Street addresses in Los Angeles County that begin like this text, the best first. Empty when there is none; refuses
 * with UNAVAILABLE when the lookup is down or not set up. `keep`: the position will be stored, which the provider
 * has to know. `guest`: nobody is logged in. Whoever calls this counts how often one person asks.
 */
export async function findAddresses(text: string, { guest = false, keep = false }: { guest?: boolean; keep?: boolean } = {}): Promise<AddressHit[]> {
  const typed = withWholeNumber(text).normalize("NFKC").replace(/[;\s]+/g, " ").trim().slice(0, 160);
  if (!looksLikeAddress(typed)) return [];
  const { city, zip } = readAddress(typed);
  if (zip && !await isCountyZip(zip)) return [];
  const key = `${keep}:${typed.toLowerCase()}`;
  const known = kept.get(key);
  if (known && Date.now() - known.at < FRESH_MS) return known.hits;
  // Two people, or one who types quickly, ask once. What failed is asked again.
  const hits = lookUp(typed, { guest, keep }).then(insideCounty).then((found) => (zip ? found : inPlace(found, city)));
  if (kept.size >= MOST_KEPT) kept.delete(kept.keys().next().value!);
  kept.set(key, { at: Date.now(), hits });
  hits.catch(() => kept.delete(key));
  return hits;
}

export async function isCountyZip(zip: string) {
  return (await areaCatalogue()).areas.some(({ name, type }) => type === "zip" && name === zip);
}

async function lookUp(text: string, { guest, keep }: { guest: boolean; keep: boolean }): Promise<AddressHit[]> {
  // A key of its own allows tying the map's public one to the site's address, which a server cannot show.
  const token = (process.env.MAPBOX_LOOKUP_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_TOKEN)?.trim();
  if (!token) throw notNow();
  for (const rule of guest ? [GUESTS, DAILY] : [DAILY]) if (!(await count(rule, "everybody")).allowed) throw notNow();
  const { areas } = await areaCatalogue();
  const edge = (side: 0 | 1 | 2 | 3, pick: (...values: number[]) => number) => pick(...areas.map(({ box }) => box[side]));
  const parameters = new URLSearchParams({
    access_token: token, autocomplete: String(!keep), bbox: [edge(0, Math.min), edge(1, Math.min), edge(2, Math.max), edge(3, Math.max)].join(","),
    country: "us", language: "en", limit: "10", permanent: String(keep), proximity: "-118.25,34.05", q: text, types: "address",
  });
  try {
    const response = await fetch(`https://api.mapbox.com/search/geocode/v6/forward?${parameters}`, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error(`The address lookup answered ${response.status}.`);
    const { features } = await response.json() as { features?: Feature[] };
    return (Array.isArray(features) ? features : []).map(hitOf).filter((hit) => hit !== null);
  } catch (error) {
    await reportError("The address lookup failed.", error);
    throw notNow();
  }
}

const notNow = () => new AppError("UNAVAILABLE", "Addresses can't be looked up right now.");

type Feature = {
  properties?: {
    context?: { address?: { address_number?: string }; place?: { name?: string }; postcode?: { name?: string }; region?: { region_code?: string } };
    coordinates?: { latitude?: number; longitude?: number };
    name?: string;
  };
};

function hitOf({ properties }: Feature): AddressHit | null {
  const { context, coordinates, name } = properties ?? {};
  const [city, zip, lat, lng] = [context?.place?.name, context?.postcode?.name?.slice(0, 5), coordinates?.latitude, coordinates?.longitude];
  if (!name || !context?.address?.address_number || !city || !/^\d{5}$/.test(zip ?? "") || context.region?.region_code !== "CA") return null;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  const line1 = shortStreet(name);
  return { city, label: `${line1}, ${city}, CA ${zip}`, lat, line1, lng, zip: zip! };
}

/** The box around the county holds parts of its neighbours too, so the position decides. */
async function insideCounty(hits: AddressHit[]) {
  if (!hits.length) return [];
  const rows = await prisma.$queryRaw<{ index: number }[]>`
    SELECT place.index::int AS index FROM unnest(${hits.map(({ lng }) => lng)}::float8[], ${hits.map(({ lat }) => lat)}::float8[]) WITH ORDINALITY AS place(lng, lat, index)
    WHERE EXISTS (
      SELECT 1 FROM public.service_area_shapes outline JOIN public.service_areas area ON area.id = outline.service_area_id AND area.active
      WHERE public.ST_Covers(outline.shape, public.ST_SetSRID(public.ST_MakePoint(place.lng, place.lat), 4326)))`;
  const inside = new Set(rows.map(({ index }) => index - 1));
  const seen = new Set<string>();
  return hits.filter(({ label }, index) => inside.has(index) && !seen.has(label) && seen.add(label)).slice(0, MOST);
}

/**
 * Told to stay inside the county, the lookup answers "100 Main St, San Diego" with one in Los Angeles. Where the town
 * is not one of ours, only answers from a town of that name count.
 */
async function inPlace(hits: AddressHit[], place: string) {
  if (!place || !hits.length) return hits;
  const known = (await areaCatalogue()).search(place).hits;
  if (known.some(({ match }) => match !== "fuzzy")) return hits;
  const names = [place, ...known.map(({ area }) => area.name)].map(plainText);
  return hits.filter(({ city }) => names.some((name) => plainText(city).startsWith(name)));
}
