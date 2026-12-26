import { prisma } from "@liber/db";

/** About five metres: nobody sees the difference on a map, and the outline of Los Angeles is a tenth of the size. */
const TOLERANCE = 0.00005;

export type Outline = { coordinates: [lng: number, lat: number][][][]; type: "MultiPolygon" };

/** Drawing the county takes the database more than a second, and anybody may ask for it. All outlines together are 3 MB. */
const drawn = new Map<string, Promise<string | null>>();

/**
 * The outline of one place in one version as it is sent (`Outline`), or null. A version never changes, so whoever has it
 * may keep it for good. Old versions stay readable: a page that was opened before an update still asks for them. The
 * county stores some places in parts that touch (Encino); here they are one shape, so no line runs through the middle.
 * Repairing a shape can leave a line behind (Los Angeles), which is no part of the place.
 */
export function outlineOf(slug: string, version: string): Promise<string | null> {
  const key = `${slug}/${version}`;
  const known = drawn.get(key);
  if (known) return known;
  const asked = draw(slug, version);
  drawn.set(key, asked);
  // Only what there is, so that nobody fills the memory with names they make up.
  asked.then((outline) => { if (!outline) drawn.delete(key); }, () => drawn.delete(key));
  return asked;
}

async function draw(slug: string, version: string) {
  const [found] = await prisma.$queryRaw<{ outline: string }[]>`
    SELECT public.ST_AsGeoJSON(public.ST_Multi(public.ST_CollectionExtract(public.ST_SimplifyPreserveTopology(
      public.ST_UnaryUnion(public.ST_MakeValid(public.ST_GeomFromGeoJSON(version.geojson -> 'geometry'))), ${TOLERANCE}), 3)), 5) AS outline
    FROM public.service_area_geometry_versions version
    JOIN public.service_areas area ON area.id = version.service_area_id AND area.active
    WHERE area.slug = ${slug} AND left(version.sha256, 12) = ${version}
    ORDER BY version.created_at DESC LIMIT 1`;
  return found?.outline ?? null;
}
