import { prisma } from "@liber/db";
import { areaName, COUNTY, type Area } from "../../lib/areas";
import { createAreaIndex } from "../../lib/area-search";

export type KnownArea = Area & { id: string };
type Catalogue = { areas: KnownArea[]; byId: Map<string, KnownArea>; bySlug: Map<string, KnownArea>; readAt: number; search: ReturnType<typeof createAreaIndex> };

/** The list changes only with a reviewed release, so each server keeps it. A stale one is better than none. */
const FRESH_MS = 5 * 60_000;
/**
 * So much of a place lies in a larger one when people are told that it is part of it. Outlines of ZIP codes never end exactly
 * where a city does. Half would be wrong here: two thirds of the San Fernando Valley are Los Angeles, but Burbank is not.
 */
const PART_OF = 0.9;
let kept: Catalogue | null = null;
let reading: Promise<Catalogue> | null = null;

/** Every place LiberDoor covers. */
export async function areaCatalogue(): Promise<Catalogue> {
  if (kept && Date.now() - kept.readAt < FRESH_MS) return kept;
  reading ??= readAreas()
    .then((catalogue) => (kept = catalogue))
    .finally(() => { reading = null; });
  if (!kept) return reading;
  reading.catch(() => undefined);
  return kept;
}

export const areaBySlug = async (slug: string) => (await areaCatalogue()).bySlug.get(slug) ?? null;

async function readAreas(): Promise<Catalogue> {
  // `within`: the smallest comes first.
  const rows = await prisma.$queryRaw<{
    city: string | null; east: number; id: string; label: string; lat: number; lng: number; north: number; parts: string[]; shape: string | null; slug: string; south: number;
    terms: string[]; type: Area["type"]; west: number; within: string[];
  }[]>`
    WITH sizes AS MATERIALIZED (SELECT service_area_id AS id, public.ST_Area(shape) AS size FROM public.service_area_shapes)
    SELECT area.id, area.slug, area.label, area.type, coalesce(area.city, area.lies_in) AS city,
      coalesce(area.middle_lng, area.center_lng) AS lng, coalesce(area.middle_lat, area.center_lat) AS lat,
      area.bbox_west AS west, area.bbox_south AS south, area.bbox_east AS east, area.bbox_north AS north,
      left(outline.sha256, 12) AS shape,
      ARRAY(SELECT term_normalized FROM public.service_area_search_terms WHERE service_area_id = area.id AND part_name IS NULL ORDER BY 1) AS terms,
      ARRAY(SELECT part_name FROM public.service_area_search_terms WHERE service_area_id = area.id AND part_name IS NOT NULL ORDER BY 1) AS parts,
      ARRAY(
        SELECT larger.slug FROM public.service_area_overlaps same
        JOIN sizes own ON own.id = same.area_id JOIN sizes theirs ON theirs.id = same.other_id AND theirs.size > own.size
        JOIN public.service_areas larger ON larger.id = same.other_id AND larger.active
        WHERE same.area_id = area.id AND same.share >= ${PART_OF}::real AND larger.slug <> ${COUNTY} ORDER BY theirs.size, larger.slug
      ) AS within
    FROM public.service_areas area
    JOIN public.markets market ON market.id = area.market_id AND market.active
    LEFT JOIN public.service_area_geometry_versions outline ON outline.id = area.current_geometry_id
    WHERE area.active AND area.type IN ('city', 'neighborhood', 'region', 'zip')
    ORDER BY area.type, area.label, area.slug`;
  if (!rows.length) throw new Error("There are no active areas.");
  const areas = rows.map(({ city, east, id, label, lat, lng, north, parts, shape, slug, south, terms, type, west, within }): KnownArea => ({
    box: [west, south, east, north], center: [lng, lat], city, id, name: areaName({ city, label }), parts, shape, slug,
    // Everything else a ZIP code is called says what is there, and that is its city.
    terms: type === "zip" ? [] : otherNames(label, terms), type, within,
  }));
  return { areas, byId: new Map(areas.map((area) => [area.id, area])), bySlug: new Map(areas.map((area) => [area.slug, area])), readAt: Date.now(), search: createAreaIndex(areas) };
}

/** Only names that say something new: not "pasadena ca" or "city of pasadena". */
function otherNames(label: string, terms: string[]) {
  const own = label.replace(/ \(Unincorporated\)$/, "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return terms.filter((term) => !term.includes(own) && !/ ca$|^unincorporated /.test(term));
}
