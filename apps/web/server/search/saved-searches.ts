import { prisma } from "@liber/db";
import { EMPTY_SEARCH, MOST_SAVED, readSearch, searchKey, type Alert, type SearchQuery } from "@liber/validators";
import { factsOf } from "../../lib/search-facts";
import { placeInView, placeName, searchAsks, searchName } from "../../lib/search-words";
import { areaCatalogue } from "../areas/catalogue";
import type { Tx } from "../core/db";
import { noteFound, pieceOf, readDemand, type DemandInput } from "./demand-query";
import { homesInSearch } from "./homes";

/** A saved search, as far as the map has to recognize it: `key` is what searchKey() writes, `at` since when it says this. */
export type SavedMark = { alert: Alert; at: string; id: string; key: string; name: string };
/** All of one seller, as the server knew them at `asOf`. */
export type SavedMarks<T extends SavedMark = SavedMark> = { asOf: string; marks: T[] };
export type SavedSearchFacts = SavedMark & {
  /** What it filters by, in words. */
  asks: string[];
  /** Buyers who came in or changed since the seller last opened it, whom it did not find then and whom the seller never invited. */
  fresh: number;
  /** The home or the place it was made for does not exist any more, so nobody can match. */
  gone: boolean;
  /** Everybody who fits. */
  total: number;
  viewedAt: string;
};

const select = { alert: true, id: true, name: true, query: true, updatedAt: true } as const;

export async function savedMarks(sellerId: string): Promise<SavedMarks> {
  const asOf = new Date().toISOString();
  const rows = await prisma.savedSearch.findMany({ select, where: { userId: sellerId } });
  return { asOf, marks: rows.map(({ query, updatedAt, ...row }) => ({ ...row, at: updatedAt.toISOString(), key: query })) };
}

/** The seller's searches, the newest first. */
export async function savedSearches(sellerId: string): Promise<SavedMarks<SavedSearchFacts>> {
  const asOf = new Date().toISOString();
  const rows = await prisma.savedSearch.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { ...select, viewedAt: true }, where: { userId: sellerId },
  });
  const searches = rows.map((row) => ({ query: readSearch(row.query).query, row }));
  const ask = await demandAsker(sellerId, searches.map(({ query }) => query));
  const marks: SavedSearchFacts[] = [];
  // One after the other, so that one page with fifty searches does not take every connection.
  for (const { query, row: { query: key, updatedAt, viewedAt, ...row } } of searches) {
    const { names, input } = ask(query);
    const { fresh, total } = input ? await readDemand({ ...input, only: "here", page: 1, perPage: 1, since: viewedAt, unseen: { by: viewedAt, search: row.id } }) : { fresh: 0, total: 0 };
    marks.push({ ...row, asks: searchAsks(query, names), at: updatedAt.toISOString(), fresh, gone: !input, key, total, viewedAt: viewedAt.toISOString() });
  }
  return { asOf, marks };
}

/**
 * The seller saw exactly this search, asked for at this moment, if it is one of the saved ones. Everybody who fits it is
 * written down: whatever these buyers change later, in this search they are not new, and no alert tells of them.
 */
export async function searchOpened(sellerId: string, key: string, at = new Date()) {
  const search = await prisma.savedSearch.findUnique({ select: { id: true }, where: { userId_query: { query: key, userId: sellerId } } });
  if (!search) return;
  const asked = readSearch(key).query;
  const { input } = (await demandAsker(sellerId, [asked]))(asked);
  if (input) await noteFound({ ...input, only: "here", page: 1, since: at }, search.id);
  await prisma.savedSearch.updateMany({ data: { viewedAt: at }, where: { id: search.id, viewedAt: { lt: at } } });
}

const homeSearch = (homeId: string) => ({ ...EMPTY_SEARCH, home: homeId });
const keyOf = (ownerId: string, homeId: string) => ({ query: searchKey(homeSearch(homeId)), userId: ownerId });

/** Whether LiberDoor tells the owner of this home about new buyers for it. */
export async function isWatched(ownerId: string, homeId: string) {
  const search = await prisma.savedSearch.findUnique({ select: { alert: true }, where: { userId_query: keyOf(ownerId, homeId) } });
  return search !== null && search.alert !== "OFF";
}

/**
 * Once buyers can be invited to a home, its owner hears once a day of new ones who fit it, without asking for it. A search
 * they have for it already stays as it is, also one whose alert is off. True when LiberDoor will tell them.
 */
export async function watchHome(tx: Tx, { id, name, ownerId }: { id: string; name: string; ownerId: string }) {
  const key = keyOf(ownerId, id);
  const before = await tx.savedSearch.findUnique({ select: { alert: true }, where: { userId_query: key } });
  if (before) return before.alert !== "OFF";
  if (await tx.savedSearch.count({ where: { userId: ownerId } }) >= MOST_SAVED) return false;
  const now = new Date();
  // They may be saving the same one at this moment.
  await tx.savedSearch.createMany({ data: [{ ...key, checkedAt: now, name: searchName(homeSearch(id), { home: name }), propertyId: id, viewedAt: now }], skipDuplicates: true });
  return true;
}

/**
 * What readDemand() needs for each of these searches of one seller. No `input` when the home or the place is gone: without
 * it every buyer would seem to match.
 */
export async function demandAsker(sellerId: string, queries: SearchQuery[]) {
  const homeIds = [...new Set(queries.flatMap(({ home }) => home ?? []))];
  const [catalogue, homes] = await Promise.all([areaCatalogue(), homesInSearch(sellerId, homeIds)]);
  return (query: SearchQuery) => {
    const area = query.area ? catalogue.bySlug.get(query.area) : undefined;
    const home = homes.find(({ id }) => id === query.home);
    const input: Omit<DemandInput, "page"> = {
      areaId: area?.id, home: { areas: home?.areas, facts: factsOf(query, home?.facts), id: home?.id ?? "search", near: home?.near }, now: new Date(),
      piece: pieceOf(query.map, catalogue.areas), query, sort: "new", viewer: { id: sellerId, rounded: false }, withCurve: false, withPins: false,
    };
    const gone = Boolean((query.area && !area) || (query.home && !home));
    return { input: gone ? null : input, names: { area: area && placeName(area), home: home?.facts.name, near: placeInView(query, catalogue.areas) } };
  };
}
