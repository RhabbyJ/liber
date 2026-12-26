import { Prisma, type prisma } from "@liber/db";

/** How far from a home an area may begin and still be "nearby": two miles. */
const NEARBY_METRES = 3_219;

/**
 * The areas each home lies in or close to. A buyer who only wants one of these may still like the home, one who wants
 * the other end of the county will not. A home without a position is taken to stand in the middle of its ZIP code.
 */
export async function areasNearHomes(client: Pick<typeof prisma, "$queryRaw">, homeIds: string[]): Promise<Map<string, Set<string>>> {
  const near = new Map(homeIds.map((id) => [id, new Set<string>()]));
  if (!homeIds.length) return near;
  const rows = await client.$queryRaw<{ areaId: string; homeId: string }[]>`
    SELECT home.id AS "homeId", area.service_area_id AS "areaId"
    FROM (
      SELECT home.id, public.ST_Buffer(coalesce(public.ST_SetSRID(public.ST_MakePoint(home.lng::float8, home.lat::float8), 4326), public.ST_PointOnSurface(around.shape))::public.geography, ${NEARBY_METRES})::public.geometry AS round
      FROM public."SellerProperty" home
      LEFT JOIN public.service_areas zip ON (home.lat IS NULL OR home.lng IS NULL) AND zip.active AND zip.type = 'zip' AND zip.postal_code = left(btrim(home.zip), 5)
      LEFT JOIN public.service_area_shapes around ON around.service_area_id = zip.id
      WHERE home.id IN (${Prisma.join(homeIds)})
    ) home
    JOIN public.service_area_shapes area ON public.ST_Intersects(area.shape, home.round)`;
  for (const { areaId, homeId } of rows) near.get(homeId)!.add(areaId);
  return near;
}
