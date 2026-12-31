import { prisma, Prisma } from "@liber/db";
import type { FitSteps } from "../../lib/search-curve";
import { comparesHomes, isApprovedSeller, seesBuyers, type SessionUser } from "../authz";
import { AppError } from "../core/errors";
import { reportError } from "../core/report";
import { budgetColumns } from "./demand-query";
import { homesInSearch } from "./homes";
import { limitSearches } from "./limits";
import { canMeet, closeMatch, homeAreaRows, homeRows, matchColumns, type HomeInSearch } from "./match-sql";

const { sql } = Prisma;

/**
 * How many buyers each of the seller's homes fits exactly, and how many miss by one thing: the number the map says for the
 * same home, which goes by rounded budgets until the seller is approved. Null for an account on hold.
 */
export async function countMatches(seller: SessionUser, homeIds: string[]): Promise<Map<string, { close: number; exact: number }> | null> {
  if (!comparesHomes(seller)) return null;
  const counts = new Map(homeIds.map((id) => [id, { close: 0, exact: 0 }]));
  const [rounded, sellerId] = [!seesBuyers(seller), seller.id];
  const homes = await homesInSearch(sellerId, homeIds);
  // With a place only the buyers who want something near it have to be compared.
  const [placed, elsewhere] = [homes.filter(({ areas }) => areas.size), homes.filter(({ areas }) => !areas.size)];
  for (const rows of await Promise.all([count(sellerId, placed, { placed: true, rounded }), count(sellerId, elsewhere, { placed: false, rounded })])) {
    for (const { close, exact, id } of rows) counts.set(id, { close, exact });
  }
  return counts;
}

/** How many buyers a home fits exactly, for the news that it is verified. That does not wait for this, so it never fails: undefined without a place or an answer. */
export async function fittingBuyers(homeId: string) {
  try {
    const owner = (await prisma.sellerProperty.findUnique({ select: { ownerUserId: true }, where: { id: homeId } }))?.ownerUserId;
    const homes = owner ? (await homesInSearch(owner, [homeId])).filter(({ areas }) => areas.size) : [];
    if (!homes.length) return undefined;
    return (await count(owner!, homes, { placed: true, rounded: false }))[0]?.exact ?? 0;
  } catch (error) {
    await reportError("The buyers who fit a home could not be counted.", error);
    return undefined;
  }
}

type How = { placed: boolean; rounded: boolean };

async function count(sellerId: string, homes: HomeInSearch[], how: How) {
  if (!homes.length) return [];
  return prisma.$queryRaw<{ close: number; exact: number; id: string }[]>`
    ${compared(sellerId, homes, how)}
    SELECT id, (count(*) FILTER (WHERE missed = 0))::integer AS exact, (count(*) FILTER (WHERE ${closeMatch(sql`missed`, sql`far`)}))::integer AS close
    FROM compared GROUP BY 1`;
}

/**
 * How many buyers fit one of the seller's homes at any price: what countMatches() says once that price is saved. For the page
 * where it is chosen, which works without this, so it never fails: null when there is nothing to compare or no answer now.
 */
export async function fitsByPrice(seller: SessionUser, homeId: string): Promise<FitSteps | null> {
  if (!isApprovedSeller(seller)) return null;
  try {
    const [home] = await homesInSearch(seller.id, [homeId]);
    // Without a place everybody in the county would count.
    if (!home?.areas.size) return null;
    await limitSearches({ viewer: seller });
    const steps = await prisma.$queryRaw<{ buyers: number; price: number }[]>`
      ${compared(seller.id, [{ ...home, facts: { ...home.facts, price: null } }], { placed: true, rounded: false })},
      step AS (
        SELECT ceil(coalesce(low, 0)) AS price, 1 AS change FROM compared WHERE missed = 0
        UNION ALL SELECT floor(high) + 1, -1 FROM compared WHERE missed = 0 AND high IS NOT NULL
      )
      SELECT price, (sum(sum(change)) OVER (ORDER BY price))::integer AS buyers FROM step GROUP BY 1 ORDER BY 1`;
    return steps.map(({ buyers, price }) => [price, buyers]);
  } catch (error) {
    if (!(error instanceof AppError)) await reportError("Buyers per price could not be counted.", error);
    return null;
  }
}

/** Every buyer this seller can meet beside each of the homes: what they can pay, and what they would miss. */
const compared = (sellerId: string, homes: HomeInSearch[], { placed, rounded }: How) => {
  const { joins, where } = canMeet(sellerId);
  const { high, low } = budgetColumns(rounded);
  return sql`
  WITH home AS MATERIALIZED (${homeRows(homes)}),
  ${placed ? sql`placed AS MATERIALIZED (
    SELECT place.id AS home_id, choice.buyer_profile_id AS id, bool_or(place.inside) AS inside
    FROM (${homeAreaRows(homes)}) place JOIN public.buyer_desired_service_areas choice ON choice.service_area_id = place.area GROUP BY 1, 2
  ),` : Prisma.empty}
  compared AS (
    SELECT home.id, budget.low, budget.high, matched.missed, matched.far
    FROM public."BuyerProfile" profile ${joins}
    ${placed ? sql`JOIN placed ON placed.id = profile.id JOIN home ON home.id = placed.home_id` : sql`CROSS JOIN (SELECT NULL::boolean AS inside) placed CROSS JOIN home`}
    CROSS JOIN LATERAL (SELECT ${low} AS low, ${high} AS high) budget
    CROSS JOIN LATERAL (SELECT ${matchColumns(homes, { high: sql`budget.high`, low: sql`budget.low`, rank: false })}) matched
    WHERE ${where}
  )`;
};
