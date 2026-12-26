import { writeSearch, type SearchQuery } from "@liber/validators";
import { useSyncExternalStore } from "react";
import { currentPerson } from "./whose-tab";

// The search somebody left on the map, so that "Map" in the menu leads back to it from every other page.

const PREFIX = "liber-search:";
const listeners = new Set<() => void>();

/** Without the piece of the map and the page of the list: whoever comes back begins at the top. It stays with one person, and goes with them. */
export function keepSearch(query: SearchQuery) {
  const person = currentPerson();
  const text = person && writeSearch({ ...query, map: null, page: 1 });
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX) && !(text && key === PREFIX + person)) localStorage.removeItem(key);
    if (text) localStorage.setItem(PREFIX + person, text);
  } catch { /* No storage: the map begins anew each time. */ }
  for (const listener of listeners) listener();
}

/** Where the map goes on. */
export function lastSearch() {
  try {
    const person = currentPerson();
    const text = person && localStorage.getItem(PREFIX + person);
    return text ? `/?${text}` : "/";
  } catch {
    return "/";
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const nowhere = () => "/";

export const useLastSearch = () => useSyncExternalStore(subscribe, lastSearch, nowhere);
