import { prisma, Prisma } from "@liber/db";
import { MAX_AREAS, SEARCH_PAGE, TIMELINES, valuesOf, type MapBox, type SearchQuery, type Sort } from "@liber/validators";
import { TIME_ZONE } from "../../lib/format";
import { showsCounty } from "../../lib/map-county";
import { PRICE_STOPS } from "../../lib/price-stops";
import type { KnownArea } from "../areas/catalogue";
import { SAME_PLACE } from "../areas/home-areas";
import { testingMode } from "../testing-mode";
import { canMeet, closeMatch, homeAreaRows, homeRows, howFarOff, matchColumns, MISSED, type HomeInSearch } from "./match-sql";

const { empty, raw, sql } = Prisma;
const PLACES = Array.from({ length: MAX_AREAS }, (_, index) => raw(String(index)));

/** The filters that are not about the home: one more bit each in `missed`. */
export const FILTERED = { map: 1_024, financing: 2_048, within: 4_096, badges: 8_192, area: 16_384, invited: 32_768 } as const;
const MAP = raw(String(FILTERED.map));
/** A pin counts everybody who wants its area, wherever somebody is looking. */
const ANYWHERE = raw(String(FILTERED.map | FILTERED.area));
const BUDGET = raw(String(MISSED.budget));
/** Everything a buyer wants of a home: whoever misses nothing else passes all filters about the buyer. */
const WISHES = raw(String(Object.values(MISSED).reduce((sum, bit) => sum + bit)));

/** Of the buyers who want a place where nobody fits, so many are shown with what they miss, the close matches among them. */
const OTHERS = 12;

/** So long a buyer is called new. */
export const NEW_FOR_MS = 7 * 86_400_000;

/** People who only see previews get budgets in steps, and are searched by the same steps, so no filter can find the exact number. */
export const PREVIEW_STEP = 50_000;
const STEP = raw(String(PREVIEW_STEP));

/** What a buyer can pay, exactly or as a preview says it. */
export const budgetColumns = (rounded: boolean) => (rounded
  ? { high: sql`(ceil(profile."budgetMax" / ${STEP}) * ${STEP})::float8`, low: sql`(floor(profile."budgetMin" / ${STEP}) * ${STEP})::float8` }
  : { high: sql`profile."budgetMax"::float8`, low: sql`profile."budgetMin"::float8` });

/** The piece of the map somebody looks at: its middle, and the ids of the areas whose pin lies on it. */
type Piece = { areas: string[]; middle: [lng: number, lat: number] };

/** Null when it is the whole county: whoever sees all of it has not narrowed anything down. */
export function pieceOf(map: MapBox | null, areas: KnownArea[]): Piece | null {
  if (!map || showsCounty(map)) return null;
  const [west, south, east, north] = map;
  const inside = areas.filter(({ center: [lng, lat] }) => lng >= west && lng <= east && lat >= south && lat <= north);
  return { areas: inside.map(({ id }) => id), middle: [(west + east) / 2, (south + north) / 2] };
}

export type DemandInput = {
  /** The chosen area's id, and those of the larger places around it: who names only one of these comes after who names the place itself. */
  areaId?: string | null;
  around?: string[];
  /** Only buyers who want exactly one of these areas, by slug: the panel of a pin. */
  at?: string[];
  home: HomeInSearch;
  now: Date;
  /** Looks at nobody else: who is new after `since`, or who wants the chosen place. What the answer says about the others is then missing. */
  only?: "here" | "new";
  page: number;
  perPage?: number;
  piece?: Piece | null;
  query: Pick<SearchQuery, "badges" | "financing" | "invited" | "within">;
  /** Counts as `fresh` who came in or changed what they look for after this. Without it, who came in this week. */
  since?: Date;
  sort: Sort;
  /** Then nobody counts as `fresh` whom this saved search had found by then (or ever), or whom its seller has invited. */
  unseen?: { by?: Date; search: string };
  /** `id`: whose hidden and blocked people are left out, and who does not meet themselves. `rounded`: only sees previews. */
  viewer: { id: string | null; rounded: boolean };
  /** How many buyers can pay which price, and which places everybody wants: both cost time, and not every question needs them. */
  withCurve: boolean;
  withPins: boolean;
};

export type DemandRow = {
  /** Fits, whatever piece of the map is shown. */
  all: number;
  /** The budget in the middle of those who fit. */
  budget: number | null;
  /** How many more would fit without one wish or filter, by its bit. */
  alone: Record<string, number> | null;
  close: number;
  /** How many of those who fit this seller has invited to the home. */
  invited: number;
  /** [first price stop, last price stop, buyers] */
  curve: [number, number, number][] | null;
  /** How many of those who fit are new, see `since`. */
  fresh: number;
  /** The places that were asked for: the chosen one with those that are the same, on the shown piece of the map. Null without either. */
  here: string[] | null;
  /** The buyers on this page: first those who fit, then the close matches. */
  ids: string[];
  /** When nobody fits: who else wants the place, the least far off first. */
  others: string[] | null;
  /** When nobody fits: what those can pay who miss nothing but the price. */
  prices: { cheap: number; dear: number; high: number | null; low: number | null } | null;
  /** The page that was read: the last one when a later one was asked for. */
  page: number;
  /** The areas of every buyer who fits, in the chosen area or not, as numbers from `slugs`: "12,45;12;7,45" are three buyers. */
  sets: string | null;
  slugs: Record<string, string> | null;
  /** How many of those who fit can buy within three months. */
  soon: number;
  /** Fits, and wants a place on the shown piece of the map. */
  total: number;
};

/** Everything one search needs to know about the buyers, from one filtered set. */
export async function readDemand(input: DemandInput): Promise<DemandRow> {
  const [row] = await prisma.$queryRaw<DemandRow[]>(demandSql(input));
  return row;
}

/** Writes down everybody who fits as found by this saved search, except who came in or changed after `since`. */
export const noteFound = (input: DemandInput & { since: Date }, search: string) => prisma.$executeRaw(noteSql(input, search));

export const noteSql = (input: DemandInput & { since: Date }, search: string) => sql`${scoredSql(input)}
  INSERT INTO public."SavedSearchHit" ("savedSearchId", "buyerProfileId", "foundAt")
  SELECT ${search}::uuid, id, ${input.since} FROM scored WHERE missed = 0 AND id NOT IN (SELECT changed.id FROM changed)
    AND id NOT IN (SELECT "buyerProfileId" FROM public."SavedSearchHit" WHERE "savedSearchId" = ${search}::uuid)
  ON CONFLICT DO NOTHING`;

export function demandSql(input: DemandInput) {
  const { areaId, at, home, now, only, page, perPage = SEARCH_PAGE, piece, since, sort, withCurve, withPins } = input;
  // The panel of a pin shows only who fits, so there nobody else is counted, sent or given a page.
  const close = at ? sql`false` : closeMatch(sql`missed`, sql`far`);
  // By the day, as the cards say it, and then by what stands still: whoever comes online while somebody reads the first page
  // would otherwise push others from the second one onto it.
  const lately = sql`((active AT TIME ZONE 'UTC') AT TIME ZONE ${TIME_ZONE})::date DESC, published DESC`;
  const far = howFarOff({ high: sql`high`, low: sql`low`, missed: sql`missed`, price: sql`${home.facts.price}::float8` });
  const order = {
    active: sql`named DESC, ${lately}`,
    best: sql`invited, named DESC, ${far}, asked DESC, nice DESC, verified DESC, ${lately}`,
    budget: sql`high DESC, coalesce(low, 0) DESC, ${lately}`,
    changed: sql`changed_at DESC`,
    new: sql`published DESC`,
  }[sort];

  return sql`${scoredSql(input)},
    counted AS (
      SELECT (count(*) FILTER (WHERE missed = 0))::integer AS total, (count(*) FILTER (WHERE missed & ~${MAP} = 0))::integer AS "all",
        (count(*) FILTER (WHERE ${close}))::integer AS close, percentile_disc(0.5) WITHIN GROUP (ORDER BY high) FILTER (WHERE missed = 0) AS budget,
        (count(*) FILTER (WHERE missed = 0 AND ${since ? sql`id IN (SELECT changed.id FROM changed)` : sql`published > ${new Date(now.getTime() - NEW_FOR_MS)}`}))::integer AS fresh,
        (count(*) FILTER (WHERE missed = 0 AND soon))::integer AS soon, (count(*) FILTER (WHERE missed = 0 AND invited))::integer AS invited
      FROM scored
    ),
    shown AS (SELECT least(${page}::integer, greatest(1, ceil((total + close) / ${perPage}::numeric)::integer)) AS page FROM counted)
    SELECT counted.*, shown.page,
      ARRAY(SELECT id FROM scored WHERE missed = 0 OR ${close} ORDER BY missed <> 0, ${order}, id
        LIMIT ${perPage}::integer OFFSET (SELECT (page - 1) * ${perPage}::integer FROM shown)) AS ids,
      ${!at && !only && (areaId || home.areas?.size) ? sql`CASE WHEN "all" = 0 THEN ARRAY(SELECT id FROM scored WHERE missed & ~${WISHES} = 0 AND NOT ${close} ORDER BY ${far}, ${lately}, id
        LIMIT greatest(0, ${Math.min(OTHERS, perPage)}::integer - close)) END` : sql`NULL::text[]`} AS others,
      ${home.facts.price === null ? sql`NULL::json` : sql`CASE WHEN total = 0 THEN (SELECT json_build_object('dear', count(*) FILTER (WHERE high < price), 'high', max(high) FILTER (WHERE high < price),
        'cheap', count(*) FILTER (WHERE low > price), 'low', min(low) FILTER (WHERE low > price)) FROM scored, (SELECT ${home.facts.price}::float8 AS price) home WHERE missed = ${BUDGET}) END`} AS prices,
      ${areaId || piece ? sql`ARRAY(SELECT id::text FROM area WHERE in_view AND chosen)` : sql`NULL::text[]`} AS here,
      (SELECT json_object_agg(missed, buyers) FROM (
        SELECT missed, count(*)::integer AS buyers FROM scored WHERE missed > 0 AND missed & (missed - 1) = 0 GROUP BY 1) one) AS alone,
      ${withCurve ? sql`(SELECT json_agg(json_build_array(first, last, buyers)) FROM (
        SELECT width_bucket(coalesce(low, 0) - 0.01, ${[...PRICE_STOPS]}::float8[]) AS first, width_bucket(high, ${[...PRICE_STOPS]}::float8[]) - 1 AS last, count(*)::integer AS buyers
        FROM scored WHERE missed & ~${BUDGET} = 0 GROUP BY 1, 2) span)` : sql`NULL::json`} AS curve,
      ${withPins ? sql`(SELECT string_agg(concat_ws(',', ${Prisma.join(PLACES.map((place) => sql`area_${place}`))}), ';') FROM scored WHERE missed & ~${ANYWHERE} = 0) AS sets,
      (SELECT json_object_agg(number, slug) FROM area) AS slugs` : sql`NULL AS sets, NULL AS slugs`}
    FROM counted, shown`;
}

/** The beginning of a statement: everybody the viewer can meet in `scored`, with what they miss. */
function scoredSql({ areaId = null, around = [], at, home, now, only, piece, query, since, sort, unseen, viewer, withPins }: DemandInput) {
  const { high, low } = budgetColumns(viewer.rounded);
  const placed = Boolean(home.areas?.size);
  const rank = sort === "best";
  const badges = rank || query.badges.length > 0;
  const { joins, where } = canMeet(viewer.id);
  const bit = (passes: Prisma.Sql, filter: keyof typeof FILTERED) => sql` + CASE WHEN ${passes} THEN 0 ELSE ${raw(String(FILTERED[filter]))} END`;
  // Of a real home only its present address counts: what was sent for the one before it was about another home.
  const invited = sql`profile.id IN (SELECT invite."buyerProfileId" FROM public."Invite" invite ${home.areas ? sql`JOIN public."SellerProperty" own ON own.id = invite."propertyId"
      AND own.id = ${home.id} AND own."identityVersion" = invite."propertyIdentityVersion"` : empty} WHERE invite."sellerId" = ${viewer.id}::uuid)`;
  // Whoever wants none of these can be neither a match nor a close one, so nothing else about them is read.
  const wanting = [
    placed ? sql`SELECT placed.id FROM placed` : null,
    at ? sql`SELECT choice.buyer_profile_id FROM public.buyer_desired_service_areas choice JOIN area ON area.id = choice.service_area_id AND area.slug = ANY (${at})` : null,
    only === "here" && (areaId || piece) ? sql`SELECT choice.buyer_profile_id FROM public.buyer_desired_service_areas choice JOIN area ON area.id = choice.service_area_id AND ${areaId ? sql`area.chosen` : sql`area.in_view`}` : null,
    only === "new" ? sql`SELECT changed.id FROM changed` : null,
  ].filter((buyers) => buyers !== null);

  return sql`
    WITH area AS MATERIALIZED (
      SELECT area.id, area.slug, row_number() OVER (ORDER BY area.slug)::integer AS number, ${piece ? sql`
        area.id = ANY (${piece.areas}::uuid[]) OR area.id IN (SELECT outline.service_area_id FROM public.service_area_shapes outline
          WHERE public.ST_Covers(outline.shape, public.ST_SetSRID(public.ST_MakePoint(${piece.middle[0]}::float8, ${piece.middle[1]}::float8), 4326)))` : sql`true`} AS in_view,
        ${areaId ? sql`area.id IN (SELECT other_id FROM public.service_area_overlaps WHERE area_id = ${areaId}::uuid AND share >= ${SAME_PLACE})` : sql`true`} AS chosen
      FROM public.service_areas area JOIN public.markets market ON market.id = area.market_id AND market.active WHERE area.active
    ),
    ${since ? sql`changed AS MATERIALIZED (
      SELECT buyer.id FROM (
        SELECT id FROM public."BuyerProfile" WHERE status = 'ACTIVE' AND "hiddenAt" IS NULL AND greatest("criteriaChangedAt", "publishedAt") > ${since}
        UNION SELECT "buyerProfileId" FROM public."BuyerBadge" WHERE "badgeType" = ANY (${query.badges}::public."BadgeType"[]) AND greatest("createdAt", "grantedAt") > ${since}
      ) buyer ${unseen ? sql`
      WHERE NOT EXISTS (SELECT 1 FROM public."SavedSearchHit" hit WHERE hit."savedSearchId" = ${unseen.search}::uuid AND hit."buyerProfileId" = buyer.id ${unseen.by ? sql`AND hit."foundAt" <= ${unseen.by}` : empty})
        AND NOT EXISTS (SELECT 1 FROM public."Invite" invite WHERE invite."sellerId" = ${viewer.id}::uuid AND invite."buyerProfileId" = buyer.id)` : empty}
    ),` : empty}
    home AS MATERIALIZED (${homeRows([home])}),
    placed AS MATERIALIZED (
      SELECT choice.buyer_profile_id AS id, bool_or(place.inside) AS inside
      FROM (${homeAreaRows([home])}) place JOIN public.buyer_desired_service_areas choice ON choice.service_area_id = place.area GROUP BY 1
    ),
    wanted AS MATERIALIZED (
      SELECT choice.buyer_profile_id AS id, bool_or(area.in_view) AS in_view, bool_or(area.chosen) AS chosen,
        ${areaId ? sql`bool_or(area.chosen AND area.id <> ALL (${around}::uuid[]))` : sql`true`} AS named
        ${withPins ? Prisma.join(PLACES.map((place) => sql`, max(area.number) FILTER (WHERE choice.position = ${place}) AS area_${place}`), "") : empty}
      FROM public.buyer_desired_service_areas choice JOIN area ON area.id = choice.service_area_id
      WHERE true ${wanting.length ? Prisma.join(wanting.map((buyers) => sql`AND choice.buyer_profile_id IN (${buyers})`), " ") : empty}
      GROUP BY 1
    ),
    ${badges ? sql`badge AS MATERIALIZED (
      SELECT owner.id, count(*)::integer AS verified, (count(*) FILTER (WHERE "badgeType" = ANY (${query.badges}::public."BadgeType"[])))::integer AS chosen,
        max(greatest(badge."createdAt", "grantedAt")) FILTER (WHERE "badgeType" = ANY (${query.badges}::public."BadgeType"[])) AS chosen_at
      FROM public."BuyerBadge" badge JOIN public."BuyerProfile" owner ON owner.id = badge."buyerProfileId"
      WHERE badge.status = 'ACTIVE' AND ("expiresAt" IS NULL OR "expiresAt" > ${now}) AND (NOT "isTest" OR ${testingMode()}) AND coalesce("coversBudget" >= owner."budgetMax", true)
      GROUP BY 1
    ),` : empty}
    scored AS MATERIALIZED (
      SELECT profile.id, budget.low, budget.high, profile."publishedAt" AS published, greatest(profile."lastRefreshedAt", account."lastActiveAt") AS active,
        profile.timeline = ANY (${soonerThan("THREE_MONTHS")}::public."BuyingTimeline"[]) AS soon,
        greatest(profile."criteriaChangedAt", profile."publishedAt"${badges ? sql`, badge.chosen_at` : empty}) AS changed_at,
        ${badges ? sql`coalesce(badge.verified, 0)` : sql`0`} AS verified, matched.asked, matched.far, matched.nice, wanted.named,
        ${home.areas && viewer.id ? invited : sql`false`} AS invited,
        ${withPins ? sql`${Prisma.join(PLACES.map((place) => sql`wanted.area_${place}`))},` : empty}
        matched.missed
          ${piece ? bit(sql`wanted.in_view`, "map") : empty}
          ${areaId ? bit(sql`wanted.chosen`, "area") : empty}
          ${query.financing.length ? bit(sql`profile.financing = ANY (${query.financing}::public."Financing"[])`, "financing") : empty}
          ${query.within ? bit(sql`profile.timeline = ANY (${soonerThan(query.within)}::public."BuyingTimeline"[])`, "within") : empty}
          ${query.badges.length ? bit(sql`badge.chosen = ${query.badges.length}::integer`, "badges") : empty}
          ${query.invited && viewer.id ? bit(sql`NOT ${invited}`, "invited") : empty} AS missed
      FROM public."BuyerProfile" profile ${joins}
      JOIN wanted ON wanted.id = profile.id
      CROSS JOIN home
      ${placed ? sql`JOIN placed ON placed.id = profile.id` : sql`CROSS JOIN (SELECT NULL::boolean AS inside) placed`}
      ${badges ? sql`LEFT JOIN badge ON badge.id = profile.id` : empty}
      CROSS JOIN LATERAL (SELECT ${low} AS low, ${high} AS high) budget
      CROSS JOIN LATERAL (SELECT ${matchColumns([home], { high: sql`budget.high`, low: sql`budget.low`, rank })}) matched
      WHERE ${where}
    )`;
}

/** Buyers who say "flexible" can follow the seller, so they are never too late. */
function soonerThan(within: NonNullable<SearchQuery["within"]>) {
  const order = valuesOf(TIMELINES);
  return [...order.slice(0, order.indexOf(within) + 1), "FLEXIBLE"];
}
