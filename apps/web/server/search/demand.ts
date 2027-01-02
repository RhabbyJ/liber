import { SEARCH_PAGE, searchKey, type SearchQuery } from "@liber/validators";
import { after } from "next/server";
import { placesAround } from "../../lib/areas";
import { CROWD, GUEST_CARDS, type SearchAnswer } from "../../lib/search-answer";
import { factsOf, leftOut, saysSomething, sortOf, visibleTo } from "../../lib/search-facts";
import { areaCatalogue } from "../areas/catalogue";
import { comparesHomes, hasRole, seesBuyers, type SessionUser } from "../authz";
import { cardsOf } from "./cards";
import { FILTERED, pieceOf, readDemand, type DemandRow } from "./demand-query";
import { homesInSearch } from "./homes";
import { MISSED } from "./match-sql";
import { buildPins } from "./pins";
import { previewsOf } from "./previews";
import { searchOpened } from "./saved-searches";
import { showBuyers } from "./shown";

/** Which filter a bit of the search belongs to. The home's own place is no filter one could drop. */
const FILTER_OF: Partial<Record<number, keyof SearchQuery>> = {
  [MISSED.budget]: "price", [MISSED.type]: "type", [MISSED.beds]: "beds", [MISSED.baths]: "baths", [MISSED.size]: "size", [MISSED.lot]: "lot",
  [MISSED.year]: "year", [MISSED.condition]: "condition", [MISSED.must]: "features", [FILTERED.map]: "map", [FILTERED.financing]: "financing",
  [FILTERED.within]: "within", [FILTERED.badges]: "badges", [FILTERED.area]: "area", [FILTERED.invited]: "invited",
};

type Options = {
  /** Only buyers who want exactly one of these places, for the panel of a pin: wherever the map is and whatever area is chosen. */
  at?: string[];
  /** False when only the page, the order, the area or the piece of the map changed: the pins stay the same then. */
  withPins?: boolean;
};

/**
 * The one search. Approved sellers and admins get whole cards; everybody else gets previews, searched by the same rounded
 * figures they show, and guests only the first few. Nobody but an admin sees more buyers in a day than SHOWN_A_DAY, or an account
 * that costs nothing could copy the whole list.
 */
export async function searchDemand(viewer: SessionUser | null, asked: SearchQuery, { at, withPins = true }: Options = {}): Promise<SearchAnswer> {
  const full = viewer !== null && seesBuyers(viewer);
  const chosen = viewer !== null && comparesHomes(viewer) ? asked.home : null;
  const now = new Date();
  const [catalogue, homes] = await Promise.all([areaCatalogue(), chosen ? homesInSearch(viewer!.id, [chosen]) : []]);
  const home = homes[0];
  const query = visibleTo(full, at ? { ...asked, area: null } : asked, home?.facts);
  const area = query.area ? catalogue.bySlug.get(query.area) : undefined;
  const around = area ? placesAround(area).flatMap((slug) => catalogue.bySlug.get(slug)?.id ?? []) : [];
  const facts = factsOf(query, home?.facts);
  const comparing = Boolean(home) || saysSomething(facts);
  const row = await readDemand({
    areaId: area?.id, around, at, home: { areas: home?.areas, facts, id: home?.id ?? "search", near: home?.near }, now,
    page: viewer ? query.page : 1, perPage: viewer ? SEARCH_PAGE : GUEST_CARDS, piece: at ? null : pieceOf(query.map, catalogue.areas), query, sort: sortOf(query.sort, comparing),
    viewer: { id: viewer?.id ?? null, rounded: !full }, withCurve: !at, withPins: withPins && !at,
  });

  const fitting = row.ids.slice(0, Math.max(0, row.total - (row.page - 1) * SEARCH_PAGE));
  const found = [...row.ids, ...row.others ?? []];
  const open = viewer && !hasRole(viewer, "ADMIN") ? await showBuyers(viewer.id, found) : null;
  const ids = open ? found.filter((id) => open.has(id)) : found;
  // Of all the places a buyer names, a card says the one first that was asked for, then a larger one around it, then those the home lies in.
  const here = new Set(row.here);
  const rank = ({ id, slug }: { id: string; slug: string }) => (at?.includes(slug) || id === area?.id ? 0 : here.has(id) ? (around.includes(id) ? 2 : 1) : home?.areas.has(id) ? 3 : 4);
  const [cards, previews] = await Promise.all([
    full ? cardsOf(viewer.id, ids, comparing ? { areas: home?.areas, facts, leftOut: leftOut(query), near: home?.near } : null, rank) : null,
    full ? null : previewsOf(ids, comparing ? facts : null, rank),
  ]);
  const spent = ids.length < found.length;
  // Whoever sees a saved search has opened it, by its link or with the filters. The kept one can have a filter that its home has no use for any more.
  if (full && !at && !spent) after(() => Promise.all([...new Set([query, asked].map(searchKey))].map((key) => searchOpened(viewer.id, key, now))));
  return {
    advice: row.total ? null : bestDrop(row),
    all: row.all,
    cards, close: row.close,
    crowd: at || row.budget === null || row.total < CROWD ? null : { budget: row.budget, fresh: row.fresh, soon: full ? row.soon : null },
    curve: at ? null : row.curve ?? [],
    fits: cards ? cards.filter(({ id }) => fitting.includes(id)).length : Math.min(fitting.filter((id) => ids.includes(id)).length, previews!.length),
    gone: [...(asked.area && !catalogue.bySlug.has(asked.area) ? ["area" as const] : []), ...(chosen && !home ? ["home" as const] : [])],
    homeIn: [...home?.areas ?? []].flatMap((id) => catalogue.byId.get(id)?.slug ?? []),
    invited: row.invited, others: ids.filter((id) => row.others?.includes(id)).length,
    page: row.page, pins: withPins && !at ? buildPins(catalogue.bySlug, row.sets ?? "", row.slugs ?? {}) : null, previews, spent, total: row.total,
    viewer: viewer?.id ?? null,
  };
}

/** The filter that alone keeps most buyers away. Of the price it is known what those buyers can pay, when it is too much for all of them or too little. */
function bestDrop({ alone, prices }: Pick<DemandRow, "alone" | "prices">): SearchAnswer["advice"] {
  const drops = Object.entries(alone ?? {}).flatMap(([bit, more]) => {
    const drop = FILTER_OF[Number(bit)];
    return drop ? [{ drop, more }] : [];
  });
  const best = drops.sort((a, b) => b.more - a.more)[0];
  if (!best) return null;
  if (best.drop !== "price" || !prices) return best;
  return { ...best, ...(prices.dear === best.more && { upTo: prices.high! }), ...(prices.cheap === best.more && { from: prices.low! }) };
}
