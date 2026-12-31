import { Prisma } from "@liber/db";
import { HOME_FEATURES, valuesOf, type HomeType } from "@liber/validators";
import type { HomeToMatch, MatchKey } from "../../lib/match";
import { notBlocked } from "../blocks/blocks";

type Wish = Exclude<MatchKey, "nice">;
type Facts = Omit<HomeToMatch, "inArea">;

/**
 * lib/match.ts for the database: which wishes of a buyer a home misses, as one bit per wish, so that a buyer who fits
 * has 0. The same rules have to hold in both places; match-sql.database.test.ts compares them.
 */
export const MISSED: Record<Wish, number> = { area: 1, budget: 2, type: 4, beds: 8, baths: 16, size: 32, lot: 64, year: 128, condition: 256, must: 512 };

/** `areas` and `near` hold the ids of the areas a home lies in and of those close to it. Without a real home nothing is known about either. */
export type HomeInSearch = { areas?: Set<string>; facts: Facts; id: string; near?: Set<string> };

const FEATURES = valuesOf(HOME_FEATURES);
const { empty, raw, sql } = Prisma;
const TRUE = sql`true`;

/**
 * Whom somebody can meet, for a query over `profile` (a BuyerProfile): everybody who is listed, but not themselves, whom they
 * hid, or either side of a block. The listed ones are those of the view app_private.listed_buyers, which would read every
 * table twice; demand.database.test.ts compares the two. `account` is the buyer's User.
 */
export const canMeet = (viewerId: string | null) => ({
  joins: sql`JOIN public."User" account ON account.id = profile."userId" AND account.status = 'ACTIVE' AND 'BUYER' = ANY (account.roles)
      ${viewerId ? sql`LEFT JOIN public."SellerBuyerMark" mark ON mark."sellerId" = ${viewerId}::uuid AND mark."buyerProfileId" = profile.id` : empty}`,
  where: sql`profile.status = 'ACTIVE' AND profile."hiddenAt" IS NULL
        ${viewerId ? sql`AND account.id <> ${viewerId}::uuid AND mark."hiddenAt" IS NULL AND ${notBlocked(sql`account.id`, sql`${viewerId}::uuid`)}` : empty}`,
});

/** A close match: exactly one wish missed, and not by much. */
export const closeMatch = (missed: Prisma.Sql, far: Prisma.Sql) => sql`(${missed} IN (${raw(Object.values(MISSED).join(", "))}) AND NOT ${far})`;

/** howFarOff() of lib/match.ts. */
export const howFarOff = ({ high, low, missed, price }: Record<"high" | "low" | "missed" | "price", Prisma.Sql>) => sql`(CASE WHEN ${missed} = 0 THEN 0
  ELSE bit_count(${missed}::bit(16)) + CASE WHEN ${missed} & ${raw(String(MISSED.area))} = 0 THEN 0 ELSE 2 END
    + CASE WHEN ${missed} & ${raw(String(MISSED.budget))} = 0 THEN 0 ELSE 10 * least(1, greatest((${price} - ${high}) / nullif(${high}, 0), (${low} - ${price}) / nullif(${low}, 0))) END END)`;

/** The homes as rows: id, price, beds, …, with `lacks` for the features a home does not have. Both lists are null when the seller named none. */
export function homeRows(homes: HomeInSearch[]) {
  const rows = homes.map(({ areas, facts, id }) => {
    const said = facts.features.length > 0;
    return {
      baths: facts.baths, beds: facts.beds, condition: facts.condition, features: said ? facts.features : null, id,
      known: said ? FEATURES : null, lacks: said ? FEATURES.filter((feature) => !facts.features.includes(feature)) : null, lot: facts.lotSize, placed: Boolean(areas?.size), price: facts.price,
      size: facts.squareFeet, type: facts.type, year: facts.yearBuilt,
    };
  });
  return sql`SELECT * FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS home(
    id text, price float8, beds integer, baths float8, size integer, lot integer, year integer, type public."PropertySubtype", condition public."HomeCondition",
    features text[], known text[], lacks text[], placed boolean)`;
}

/** Which areas each home lies in (`inside`) or near, for the join with what buyers want. */
export function homeAreaRows(homes: HomeInSearch[]) {
  const pairs = homes.flatMap(({ areas, id, near }) => [...new Set([...areas ?? [], ...near ?? []])].map((area) => ({ area, id, inside: areas?.has(area) ?? false })));
  return sql`SELECT * FROM jsonb_to_recordset(${JSON.stringify(pairs)}::jsonb) AS place(id text, area uuid, inside boolean)`;
}

/**
 * Columns for a query over `profile` (a BuyerProfile), `home` (from homeRows) and `placed` (null when the buyer names no
 * area near the home, otherwise with `inside`). `low` and `high` are the buyer's budget as float8.
 *
 * missed  one bit per wish the home does not meet. What the home does not say is unknown and never counts.
 * asked   how many wishes could be compared, met or not.
 * far     with exactly one wish missed: whether it is missed by more than a little. A tenth of the price or the size, one
 *         room, one feature or ten years is a little; another kind of home or the other end of the county is not.
 * nice    how many nice-to-haves the home has. Both only with `rank`: they cost time and only one order needs them.
 */
export function matchColumns(homes: HomeInSearch[], { high, low, rank }: { high: Prisma.Sql; low: Prisma.Sql; rank: boolean }) {
  const say = (fact: Exclude<keyof Facts, "features">) => homes.some(({ facts }) => facts[fact] !== null);
  const features = homes.some(({ facts }) => facts.features.length);
  // Land has no rooms and a condo no lot of its own: those wishes say nothing about them.
  const except = (type: HomeType) => (homes.some(({ facts }) => facts.type === type) ? sql`home.type IS DISTINCT FROM ${raw(`'${type}'`)}` : TRUE);
  const [built, onLand] = [except("LAND"), except("CONDO")];
  const all: { asked: Prisma.Sql; far: Prisma.Sql; known: boolean; misses: Prisma.Sql; wish: Wish }[] = [
    {
      asked: sql`home.placed`, far: sql`placed.inside IS NULL`, known: homes.some(({ areas }) => areas?.size),
      misses: sql`home.placed AND NOT coalesce(placed.inside, false)`, wish: "area",
    },
    {
      asked: sql`home.price > 0 AND (${low} > 0 OR ${high} > 0)`, far: sql`home.price < ${low} * 0.9 OR home.price > ${high} * 1.1`, known: say("price"),
      misses: sql`home.price < ${low} OR home.price > ${high}`, wish: "budget",
    },
    {
      asked: sql`home.type IS NOT NULL AND cardinality(profile."homeTypes") > 0`, far: TRUE, known: say("type"),
      misses: sql`cardinality(profile."homeTypes") > 0 AND NOT home.type = ANY (profile."homeTypes")`, wish: "type",
    },
    {
      asked: sql`${built} AND home.beds IS NOT NULL AND profile."bedroomsMin" > 0`, far: sql`home.beds < profile."bedroomsMin" - 1`, known: say("beds"),
      misses: sql`${built} AND home.beds < profile."bedroomsMin"`, wish: "beds",
    },
    {
      asked: sql`${built} AND home.baths IS NOT NULL AND profile."bathroomsMin" > 0`, far: sql`home.baths < profile."bathroomsMin"::float8 - 1`, known: say("baths"),
      misses: sql`${built} AND home.baths < profile."bathroomsMin"::float8`, wish: "baths",
    },
    {
      asked: sql`${built} AND home.size IS NOT NULL AND (profile."squareFeetMin" > 0 OR profile."squareFeetMax" > 0)`,
      far: sql`home.size < profile."squareFeetMin" * 0.9::float8 OR home.size > profile."squareFeetMax" * 1.1::float8`, known: say("squareFeet"),
      misses: sql`${built} AND (home.size < profile."squareFeetMin" OR home.size > profile."squareFeetMax")`, wish: "size",
    },
    {
      asked: sql`${onLand} AND home.lot IS NOT NULL AND (profile."lotSizeMin" > 0 OR profile."lotSizeMax" > 0)`,
      far: sql`home.lot < profile."lotSizeMin" * 0.9::float8 OR home.lot > profile."lotSizeMax" * 1.1::float8`, known: say("lotSize"),
      misses: sql`${onLand} AND (home.lot < profile."lotSizeMin" OR home.lot > profile."lotSizeMax")`, wish: "lot",
    },
    {
      asked: sql`${built} AND home.year IS NOT NULL AND profile."yearBuiltMin" > 0`, far: sql`home.year < profile."yearBuiltMin" - 10`, known: say("yearBuilt"),
      misses: sql`${built} AND home.year < profile."yearBuiltMin"`, wish: "year",
    },
    {
      asked: sql`${built} AND home.condition IS NOT NULL AND cardinality(profile.conditions) > 0`,
      // Between "move-in ready" and "fixer" lies a whole renovation.
      far: sql`home.condition <> 'MILD_FIXER' AND NOT 'MILD_FIXER' = ANY (profile.conditions)`, known: say("condition"),
      misses: sql`${built} AND cardinality(profile.conditions) > 0 AND NOT home.condition = ANY (profile.conditions)`, wish: "condition",
    },
    {
      asked: sql`${built} AND home.features IS NOT NULL AND profile."mustHaves" && home.known`,
      far: sql`(SELECT count(DISTINCT wish) > 1 FROM unnest(profile."mustHaves") wish WHERE wish = ANY (home.lacks))`, known: features,
      misses: sql`${built} AND profile."mustHaves" && home.lacks`, wish: "must",
    },
  ];
  const rules = all.filter(({ known }) => known);
  if (!rules.length) return sql`0 AS missed, 0 AS asked, false AS far, 0 AS nice`;
  return sql`
    ${Prisma.join(rules.map(({ misses, wish }) => sql`CASE WHEN ${misses} THEN ${raw(String(MISSED[wish]))} ELSE 0 END`), " + ")} AS missed,
    ${rank ? Prisma.join(rules.map(({ asked }) => sql`CASE WHEN ${asked} THEN 1 ELSE 0 END`), " + ") : sql`0`} AS asked,
    CASE ${Prisma.join(rules.map(({ far, misses }) => sql`WHEN ${misses} THEN coalesce(${far}, false)`), " ")} ELSE false END AS far,
    ${rank && features ? sql`CASE WHEN ${built} AND profile."niceToHaves" && home.features
      THEN (SELECT count(DISTINCT wish)::integer FROM unnest(profile."niceToHaves") wish WHERE wish = ANY (home.features)) ELSE 0 END` : sql`0`} AS nice`;
}
