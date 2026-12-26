import { EMPTY_SEARCH, hasFact, withoutNothing, type Given, type HomeKey, type SearchQuery, type Sort } from "@liber/validators";
import type { HomeToMatch, MatchKey } from "./match";

export type SearchFacts = Omit<HomeToMatch, "inArea" | "nearArea">;
/** What a filter is called in the address, and which fact of a home it is. */
const FACT = {
  baths: "baths", beds: "beds", condition: "condition", features: "features", lot: "lotSize", price: "price", size: "squareFeet", type: "type", year: "yearBuilt",
} as const satisfies Record<HomeKey, keyof SearchFacts>;

/** What a search knows about the home. A value from the address wins over the chosen home's own. */
export function factsOf(query: SearchQuery, home?: SearchFacts | null): SearchFacts {
  const pick = <T>(given: Given<T>, own: T | null | undefined) => (given === "any" ? null : given ?? own ?? null);
  return {
    baths: pick(query.baths, home?.baths),
    beds: pick(query.beds, home?.beds),
    condition: pick(query.condition, home?.condition),
    features: pick(query.features, home?.features) ?? [],
    lotSize: pick(query.lot, home?.lotSize),
    price: pick(query.price, home?.price),
    squareFeet: pick(query.size, home?.squareFeet),
    type: pick(query.type, home?.type),
    yearBuilt: pick(query.year, home?.yearBuilt),
  };
}

/**
 * A search as this person can see and change it. Previews do not tell how or when somebody pays, so no filter may tell it
 * either, and whoever gets them can invite nobody. `home` is the chosen one, when it is theirs. And what a home of this type does not have is not asked for, whoever says what type it is.
 */
export function visibleTo(full: boolean, asked: SearchQuery, home?: SearchFacts | null): SearchQuery {
  const query = withoutNothing(full ? asked : { ...asked, financing: [], home: home ? asked.home : null, invited: null, within: null });
  const { type } = factsOf(query, home);
  for (const key of Object.keys(FACT) as HomeKey[]) if (!hasFact(type, key)) query[key] = null;
  return query;
}

/**
 * A change of the search. What the new type of home does not have, bedrooms for a piece of land, leaves the search and
 * waits in `aside`, until the type has it again. What the patch says itself always wins.
 */
export function withChange(now: SearchQuery, patch: Partial<SearchQuery>, aside: Partial<SearchQuery>) {
  const isKept = (query: SearchQuery) => ([key, value]: [string, unknown]) => value !== null && !hasFact(query.type, key as keyof SearchQuery);
  const query: SearchQuery = { ...now, ...Object.fromEntries(Object.entries(aside).filter(isKept(now))), ...patch };
  return { aside: Object.fromEntries(Object.entries(query).filter(isKept(query))) as Partial<SearchQuery>, query };
}

const LINES: Partial<Record<HomeKey, readonly MatchKey[]>> = { features: ["must", "nice"], price: ["budget"] };
/** What should not be asked for, in the words of lib/match.ts. The chosen home may well state it, so it is not "not stated". */
export const leftOut = (query: SearchQuery): MatchKey[] =>
  (Object.keys(FACT) as HomeKey[]).flatMap((key) => (query[key] === "any" ? LINES[key] ?? [key as MatchKey] : []));

/** Whether there is anything to compare buyers with. */
export const saysSomething = (facts: SearchFacts) => Object.values(facts).some((fact) => (Array.isArray(fact) ? fact.length > 0 : fact !== null));

/** The order a search really has. "Best match" needs something to compare; without it the most recently active come first. */
export const sortOf = (asked: Sort | null, comparing: boolean): Sort => (asked && asked !== "best" ? asked : comparing ? "best" : "active");

/**
 * The search without one of its filters, as the server has counted it: what the type of home has no use for did not count,
 * so it does not come back when the type goes.
 */
export function leaving(key: keyof SearchQuery, facts: SearchFacts, home?: SearchFacts | null): Partial<SearchQuery> {
  if (!(key in FACT)) return { [key]: EMPTY_SEARCH[key] };
  const keys = (Object.keys(FACT) as HomeKey[]).filter((one) => one === key || (key === "type" && !hasFact(facts.type, one)));
  return given(Object.fromEntries(keys.map((one) => [one, null])), home);
}

/** Something said about the home by hand. Null takes it back. */
export type Said = { [Key in HomeKey]?: Exclude<SearchQuery[Key], "any"> };

/**
 * How the address holds what somebody says about the home: nothing where the chosen home says the same, and "any" where
 * they take away what the chosen home says.
 */
export function given(said: Said, home?: SearchFacts | null): Partial<SearchQuery> {
  return Object.fromEntries(Object.entries(said).map(([key, value]) => {
    const own = home?.[FACT[key as HomeKey]] ?? null;
    const [wanted, has] = [value, own].map((fact) => (Array.isArray(fact) && !fact.length ? null : fact));
    return [key, wanted === null ? (has === null ? null : "any") : String(wanted) === String(has) ? null : wanted];
  }));
}
