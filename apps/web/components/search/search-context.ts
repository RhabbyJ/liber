import type { SearchQuery } from "@liber/validators";
import { createContext, useContext } from "react";
import type { Area } from "../../lib/areas";
import type { SearchAnswer } from "../../lib/search-answer";
import type { Said, SearchFacts } from "../../lib/search-facts";
import type { SellerStep } from "../../server/buyers/seller-step";
import type { MyHome } from "../../server/homes/mine";
import type { Viewer } from "./use-answers";

/** One search, for everything on the page that shows or changes it. */
export type Search = {
  /** The last good answer. It stays on the screen until the next one is there. */
  answer: SearchAnswer | null;
  area: Area | null;
  /** Whether its price bars count for this search: at most the price has changed since. */
  bars: boolean;
  /** Changes the address, and with it everything else. Starts at the first page again. */
  change: (patch: Partial<SearchQuery>) => void;
  /** Whether `answer` is about this search. If not, nothing may be said with its numbers. */
  current: boolean;
  /** While a filter is open, everything tried in it is one step for Back. */
  edit: (open: boolean) => void;
  /** What is known about the home: from the filters, otherwise from the chosen home. */
  facts: SearchFacts;
  /** Why the newest answer did not come. The last good one is still there. */
  failed: string | null;
  /** The next answer will be here in a moment. Until then the numbers of the last one may stand, dimmed. */
  fading: boolean;
  home: MyHome | null;
  homes: MyHome[];
  /** For a seller who may not open buyers yet: what is missing. */
  step: SellerStep | null;
  query: SearchQuery;
  /** Asks again. */
  retry: () => void;
  /** Says something about the home, or takes it back with null. */
  say: (said: Said) => void;
  /** Another one after each Back to another search: what lies open over the page belongs to the one before, and closes. */
  turn: number;
  viewer: Viewer;
  /** The answer to this search is on its way. */
  waiting: boolean;
};

const SearchContext = createContext<Search | null>(null);
export const SearchProvider = SearchContext.Provider;

export function useSearch() {
  const search = useContext(SearchContext);
  if (!search) throw new Error("This part belongs inside <SearchPage>.");
  return search;
}
