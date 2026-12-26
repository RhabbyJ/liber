import { Prisma, type prisma } from "@liber/db";

/** Two areas mean the same place to a buyer when at least this much of the smaller one lies in the other. */
export const SAME_PLACE = 0.5;

/**
 * The areas each home lies in: the city, the ZIP code and the neighbourhoods whose shape holds its position. A home
 * without a position counts for its ZIP code and whatever that mostly lies in.
 */
export async function areasOfHomes(client: Pick<typeof prisma, "$queryRaw">, homeIds: string[]): Promise<Map<string, Set<string>>> {
  const areas = new Map(homeIds.map((id) => [id, new Set<string>()]));
  if (!homeIds.length) return areas;
  const rows = await client.$queryRaw<{ areaId: string; homeId: string }[]>`
    SELECT home.id AS "homeId", area.service_area_id AS "areaId"
    FROM public."SellerProperty" home
    JOIN public.service_area_shapes area ON public.ST_Covers(area.shape, public.ST_SetSRID(public.ST_MakePoint(home.lng::float8, home.lat::float8), 4326))
    WHERE home.id IN (${Prisma.join(homeIds)}) AND home.lat IS NOT NULL AND home.lng IS NOT NULL
    UNION ALL
    SELECT home.id, overlap.other_id
    FROM public."SellerProperty" home
    JOIN public.service_areas zip ON zip.active AND zip.type = 'zip' AND zip.postal_code = left(btrim(home.zip), 5)
    JOIN public.service_area_overlaps overlap ON overlap.area_id = zip.id AND overlap.share >= ${SAME_PLACE}
    WHERE home.id IN (${Prisma.join(homeIds)}) AND (home.lat IS NULL OR home.lng IS NULL)`;
  for (const { areaId, homeId } of rows) areas.get(homeId)!.add(areaId);
  return areas;
}

/** The areas a position lies in, the smallest first: neighborhood or ZIP code, then the city. Empty outside the county. */
export async function areasAt(client: Pick<typeof prisma, "$queryRaw">, { lat, lng }: { lat: number; lng: number }): Promise<string[]> {
  const rows = await client.$queryRaw<{ id: string }[]>`
    SELECT area.service_area_id AS id
    FROM public.service_area_shapes area JOIN public.service_areas place ON place.id = area.service_area_id AND place.active
    WHERE public.ST_Covers(area.shape, public.ST_SetSRID(public.ST_MakePoint(${lng}::float8, ${lat}::float8), 4326))
    ORDER BY public.ST_Area(area.shape), place.slug`;
  return rows.map(({ id }) => id);
}

/** Whether a home lies in one of the areas a buyer named: null when nobody can tell. */
export function liesIn(homeAreas: Set<string> | undefined, wanted: { id: string }[]) {
  if (!homeAreas?.size || !wanted.length) return null;
  return wanted.some(({ id }) => homeAreas.has(id));
}
