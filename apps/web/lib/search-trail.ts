import { SEARCH_PAGE } from "@liber/validators";
import type { SearchAnswer } from "./search-answer";
import { currentPerson, PERSON_HEADER } from "./whose-tab";

/**
 * The list a buyer was opened from, so their page can go to the previous and next one, and back to the same place.
 * `before` and `total` place a page of a longer list: the 25th to 48th of 312. `request` is the address that page was
 * read from; with it the arrows go on through the whole list.
 */
type SearchTrail = { before?: number; href: string; ids: string[]; label: string; request?: string; total?: number };
/** `by`: whose list it is. `pages`: the first and the last one that were read by now. */
type Kept = SearchTrail & { by: string; pages?: [first: number, last: number] };
export type Trail = {
  href: string;
  label: string;
  /** The page of the list that is needed soon and not here yet. */
  missing: number | null;
  next: string | null;
  position: number;
  previous: string | null;
  total: number;
};

const KEY = "liber-trail";
/**
 * One for each place on the way: a buyer opened from the map leads to similar ones, those to others, and every step back
 * needs its own list.
 */
const KEPT = 30;
/** So many buyers before the end of what is here, the next page is read. */
const SOON = 4;

const pathOf = (href: string) => href.split("?")[0];

/** The one in use is the first. Kept for this tab only: two tabs with two searches do not get in each other's way. */
export function rememberTrail(trail: SearchTrail) {
  keep([{ ...trail, by: currentPerson() }, ...trails().filter(({ href }) => pathOf(href) !== pathOf(trail.href))].slice(0, KEPT));
}

/** Going on through this list: from now on it is the one in use. */
export function followTrail(href: string) {
  const trail = trails().find((one) => one.href === href);
  if (trail) keep([trail, ...trails().filter((one) => one.href !== href)]);
}

/** `leadsBack`: whether this address is where one gets back to. The list in use can belong to another step of the way. */
export function readTrail(buyerProfileId: string, leadsBack: (href: string) => boolean = () => true): Trail | null {
  const trail = trails().find(({ href, ids }) => ids.includes(buyerProfileId) && leadsBack(href));
  if (!trail) return null;
  const { before = 0, href, ids, label, request, total = ids.length } = trail;
  const at = ids.indexOf(buyerProfileId);
  const [first, last] = pagesOf(trail);
  const missing = !request ? null : ids.length - at <= SOON && last * SEARCH_PAGE < total ? last + 1 : at < SOON && first > 1 ? first - 1 : null;
  return { href, label, missing, next: ids[at + 1] ?? null, position: before + at + 1, previous: ids[at - 1] ?? null, total };
}

const pagesOf = ({ before = 0, pages }: Kept) => pages ?? [Math.floor(before / SEARCH_PAGE) + 1, Math.floor(before / SEARCH_PAGE) + 1];

/** One question at a time for each page. */
const reading = new Map<string, Promise<boolean>>();

/** Reads that page of the list as the list itself would, and puts it where it belongs. False when there was no answer. */
export function extendTrail(href: string, page: number) {
  const key = `${page} ${href}`;
  const answer = reading.get(key) ?? readPage(href, page).finally(() => reading.delete(key));
  reading.set(key, answer);
  return answer;
}

async function readPage(href: string, page: number) {
  const request = trails().find((one) => one.href === href)?.request;
  if (!request) return false;
  const address = new URL(request, location.origin);
  address.searchParams.set("page", String(page));
  // "manual": whoever was logged out meanwhile would get the login page, and learns it from the next thing they do.
  const response = await fetch(address, {
    cache: "no-store", headers: { [PERSON_HEADER]: currentPerson() }, redirect: "manual", signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const answer = response?.ok ? await response.json() as Pick<SearchAnswer, "cards" | "close" | "total"> : null;
  if (!answer?.cards) return false;
  const found = answer.cards.map(({ id }) => id);
  keep(trails().map((trail) => {
    if (trail.href !== href) return trail;
    const [first, last] = pagesOf(trail);
    // Lists move: somebody can stand on two pages.
    const more = found.filter((id) => !trail.ids.includes(id));
    return page > last
      ? { ...trail, ids: [...trail.ids, ...more], pages: [first, page], total: answer.total + answer.close }
      : { ...trail, before: (page - 1) * SEARCH_PAGE, ids: [...more, ...trail.ids], pages: [page, last] };
  }));
  return true;
}

function keep(kept: Kept[]) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Without storage the buyer's page just has no arrows.
  }
}

/** Not those of somebody else who used this tab before. */
function trails(): Kept[] {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter(({ by }: Kept) => !by || !currentPerson() || by === currentPerson()) : [];
  } catch {
    return [];
  }
}
