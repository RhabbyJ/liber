import { readSearch, writeSearch, type SearchQuery } from "@liber/validators";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createSteps } from "./steps";

export type Address = {
  /** Phones show the list or the map. */
  onMap: boolean;
  query: SearchQuery;
  /** The search in its one way of writing, without `view`. */
  text: string;
  /** Parts of the address that made no sense. */
  unread: string[];
};
type Change = Partial<Pick<Address, "onMap" | "query">>;

/**
 * The address is this page's memory: everything chosen is in it, so Back, reload and a copied link show the same. It
 * changes without asking the server for a page.
 */
export function useAddress() {
  const here = usePathname() === "/";
  const search = useSearchParams().toString();
  // While a buyer lies over this page the address is the buyer's.
  const [own, setOwn] = useState(search);
  const written = useMemo(() => read(own), [own]);
  // The router follows a moment later. Until then what was just chosen counts.
  const [next, setNext] = useState<Address | null>(null);
  /** Counts how often Back, Forward or a link has led to another search. Whatever lies open over the page belongs to the one before. */
  const [turn, setTurn] = useState(0);
  if (here && search !== own) {
    setOwn(search);
    if (!next && !isSame(read(search), written)) setTurn(turn + 1);
  }
  if (next && isSame(next, written)) setNext(null);
  const address = next ?? written;
  const latest = useRef(address);
  useEffect(() => { latest.current = address; }, [address]);
  const ahead = useRef(false);
  useEffect(() => { ahead.current = next !== null; }, [next]);
  const [steps] = useState(createSteps);
  useEffect(() => {
    const back = () => {
      // The router had not followed yet, so for it nothing has changed.
      if (ahead.current) setTurn((count) => count + 1);
      setNext(null);
      steps.back();
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [steps]);

  /** `quiet` changes, such as moving the map, are no step of their own for Back. False when a buyer was opened in the meantime. */
  const go = useCallback((change: (now: Address) => Change, { quiet = false } = {}) => {
    if (window.location.pathname !== "/") return false;
    const now = latest.current;
    const { onMap = now.onMap, query = now.query } = change(now);
    const to = { ...read(writeSearch(query)), onMap, unread: [] };
    if (isSame(to, now) && !now.unread.length) return true;
    latest.current = to;
    ahead.current = true;
    setNext(to);
    const write = steps.replaces(quiet) ? "replaceState" : "pushState";
    try {
      window.history[write](null, "", hrefOf(to));
    } catch {
      // Safari refuses more than a hundred changes in half a minute. The page itself goes on.
    }
    return true;
  }, [steps]);

  return { address, edit: steps.edit, go, here, turn };
}

export const hrefOf = ({ onMap, text }: Pick<Address, "onMap" | "text">) => {
  const search = [text, onMap ? "view=map" : ""].filter(Boolean).join("&");
  return search ? `/?${search}` : "/";
};

/** "Create account" over the page, which then leads back to this search. From the plain map it leads to one's own start, as in the bar. */
export const signUpFor = (role: "buyer" | "seller", href: string) => `/signup?role=${role}${href === "/" ? "" : `&next=${encodeURIComponent(href)}`}`;

const isSame = (a: Address, b: Address) => a.text === b.text && a.onMap === b.onMap;

function read(search: string): Address {
  const params = new URLSearchParams(search);
  const { query, unread } = readSearch(params);
  return { onMap: params.get("view") === "map", query, text: writeSearch(query), unread };
}
