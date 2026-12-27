import { prisma } from "@liber/db";
import { MAX_AREAS } from "@liber/validators";
import { aerialPicture, type Rings } from "../../lib/area-picture";
import { areaCatalogue } from "./catalogue";

/** A picture on a card is 400 pixels wide: a line with this many steps across the place is as fine as one can see there. */
const STEPS = 90;
/** Islands and far corners smaller than this part of the largest piece would only push the rest into a corner: Catalina is a fourteenth of the county. */
const SPECK = 0.08;

/** The rings of each place by its slug and version. There are some hundred places of about 500 letters each. */
const drawn = new Map<string, Rings>();

/** The address of the picture that shows these places from above, or null when one of them does not exist or there is no key for the map. */
export async function pictureOf(slugs: string[]): Promise<string | null> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  const { bySlug } = await areaCatalogue();
  const areas = [...new Set(slugs)].flatMap((slug) => bySlug.get(slug) ?? []);
  if (!token || !areas.length || areas.length > MAX_AREAS || areas.length < new Set(slugs).size) return null;
  const keyed = areas.map(({ id, shape, slug }) => ({ id, key: `${slug}/${shape}` }));
  const missing = keyed.filter(({ key }) => !drawn.has(key));
  if (missing.length) {
    const rings = await ringsOf(missing.map(({ id }) => id));
    for (const { id, key } of missing) drawn.set(key, rings.get(id) ?? []);
  }
  const places = keyed.map(({ key }) => drawn.get(key)!).filter((rings) => rings.length);
  return places.length ? aerialPicture(places, token) : null;
}

/** Only outer lines: what is cut out of a place (Beverly Hills out of Los Angeles) is too small to see here. */
async function ringsOf(areaIds: string[]) {
  const rows = await prisma.$queryRaw<{ id: string; ring: string }[]>`
    WITH pieces AS (
      SELECT own.service_area_id AS id, piece.geom,
        greatest(public.ST_XMax(own.shape) - public.ST_XMin(own.shape), public.ST_YMax(own.shape) - public.ST_YMin(own.shape)) / ${STEPS}::float8 AS step,
        public.ST_Area(piece.geom) / max(public.ST_Area(piece.geom)) OVER (PARTITION BY own.service_area_id) AS share
      FROM public.service_area_shapes own, LATERAL public.ST_Dump(own.shape) piece
      WHERE own.service_area_id = ANY (${areaIds}::uuid[]) AND public.ST_Dimension(piece.geom) = 2
    )
    SELECT id, public.ST_AsGeoJSON(public.ST_ExteriorRing(public.ST_SimplifyPreserveTopology(geom, step)), 5) AS ring
    FROM pieces WHERE share >= ${SPECK}::float8 ORDER BY id, share DESC`;
  const rings = new Map<string, Rings>();
  for (const { id, ring } of rows) rings.set(id, [...rings.get(id) ?? [], (JSON.parse(ring) as { coordinates: Rings[number] }).coordinates]);
  return rings;
}
