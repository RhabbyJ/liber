import { prisma, Prisma } from "@liber/db";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import { SAME_PLACE } from "../areas/home-areas";
import { hasRole, isApprovedSeller, type SessionUser } from "../authz";
import { notBlocked } from "../blocks/blocks";
import { cardsOf } from "../search/cards";
import { homesInSearch } from "../search/homes";
import { closeMatch, homeAreaRows, homeRows, matchColumns, type HomeInSearch } from "../search/match-sql";
import { showBuyers } from "../search/shown";
import { buyersOpenTo } from "./access";

const { empty, sql } = Prisma;

/** A few that are worth a look. Everybody is on the map. */
const MOST = 4;
/** Somebody who can pay half as much again looks at other homes. */
const BUDGETS_APART = 1.5;

/**
 * Up to four others who look for the same as this buyer: one of the same places, one of the same kinds of home, at about
 * the same price. First the ones `homeId`, a home of this seller, fits. It goes by the homes they look for and by nothing
 * about the person. Null when this viewer cannot open the buyer. Whoever is in the answer counts as shown today.
 */
export async function similarBuyers(viewer: SessionUser, buyerProfileId: string, homeId?: string): Promise<BuyerCardFacts[] | null> {
  const [open, [home]] = await Promise.all([
    buyersOpenTo(viewer, [buyerProfileId]),
    homeId && isApprovedSeller(viewer) ? homesInSearch(viewer.id, [homeId]) : [],
  ]);
  if (!open.has(buyerProfileId)) return null;
  const ids = (await prisma.$queryRaw<{ id: string }[]>(similarSql({ buyerProfileId, home, viewerId: viewer.id }))).map(({ id }) => id);
  // The same number a day as on the map, so this is no way around it.
  const shown = hasRole(viewer, "ADMIN") ? null : await showBuyers(viewer.id, ids);
  return cardsOf(viewer.id, shown ? ids.filter((id) => shown.has(id)) : ids, home ?? null);
}

/**
 * More places in common come first. Somebody open to a whole region has all of its places in common with everybody, so that
 * counts as one, and less than the place itself. Whether somebody can be found is asked for one at a time: joined with the
 * whole view, the database reads everybody again for each of them.
 */
function similarSql({ buyerProfileId, home, viewerId }: { buyerProfileId: string; home?: HomeInSearch; viewerId: string }) {
  return sql`
    WITH buyer AS MATERIALIZED (
      SELECT "homeTypes" AS types, coalesce("budgetMin", 0) AS low, "budgetMax" AS high FROM public."BuyerProfile" WHERE id = ${buyerProfileId}
    ),
    neighbor AS MATERIALIZED (
      SELECT theirs.buyer_profile_id AS id, least(count(DISTINCT my_place.id), count(DISTINCT their_place.id)) AS places,
        bool_or((my_place.type = 'region') = (their_place.type = 'region')) AS alike
      FROM public.buyer_desired_service_areas mine
      JOIN public.service_area_overlaps same ON same.area_id = mine.service_area_id AND same.share >= ${SAME_PLACE}
      JOIN public.buyer_desired_service_areas theirs ON theirs.service_area_id = same.other_id AND theirs.buyer_profile_id <> mine.buyer_profile_id
      JOIN public.service_areas my_place ON my_place.id = mine.service_area_id
      JOIN public.service_areas their_place ON their_place.id = theirs.service_area_id
      WHERE mine.buyer_profile_id = ${buyerProfileId}
      GROUP BY 1
    )
    ${home ? sql`, home AS MATERIALIZED (${homeRows([home])}),
    placed AS MATERIALIZED (
      SELECT choice.buyer_profile_id AS id, bool_or(place.inside) AS inside
      FROM (${homeAreaRows([home])}) place JOIN public.buyer_desired_service_areas choice ON choice.service_area_id = place.area GROUP BY 1
    )` : empty}
    SELECT profile.id
    FROM neighbor
    CROSS JOIN buyer
    JOIN public."BuyerProfile" profile ON profile.id = neighbor.id
    CROSS JOIN LATERAL (SELECT user_id FROM app_private.listed_buyers WHERE profile_id = profile.id OFFSET 0) listed
    JOIN public."User" account ON account.id = listed.user_id
    LEFT JOIN public."SellerBuyerMark" mark ON mark."sellerId" = ${viewerId}::uuid AND mark."buyerProfileId" = profile.id
    ${home ? sql`CROSS JOIN home LEFT JOIN placed ON placed.id = profile.id
    CROSS JOIN LATERAL (SELECT ${matchColumns([home], { high: sql`profile."budgetMax"::float8`, low: sql`profile."budgetMin"::float8`, rank: false })}) matched` : empty}
    WHERE profile."homeTypes" && buyer.types
      AND profile."budgetMax" BETWEEN buyer.high / ${BUDGETS_APART}::numeric AND buyer.high * ${BUDGETS_APART}::numeric
      AND profile."budgetMax" >= buyer.low AND coalesce(profile."budgetMin", 0) <= buyer.high
      AND listed.user_id <> ${viewerId}::uuid AND mark."hiddenAt" IS NULL AND ${notBlocked(sql`listed.user_id`, sql`${viewerId}::uuid`)}
    ORDER BY ${home ? sql`CASE WHEN matched.missed = 0 THEN 0 WHEN ${closeMatch(sql`matched.missed`, sql`matched.far`)} THEN 1 ELSE 2 END,` : empty}
      neighbor.places DESC, neighbor.alike DESC, abs(profile."budgetMax" - buyer.high), greatest(profile."lastRefreshedAt", account."lastActiveAt") DESC, profile.id
    LIMIT ${MOST}`;
}
