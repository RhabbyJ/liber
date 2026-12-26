"use client";

import { useEffect, useSyncExternalStore } from "react";
import { onPersonChange } from "../../lib/whose-tab";

/** A page of the admin area that one can go back to. */
export type Place = { href: string; label: string };

// For this tab only: two tabs with two searches do not get in each other's way.
const KEY = "liber-admin-way";
const LONGEST = 12;
const nothingToHear = () => () => undefined;

function stored() {
  try {
    return sessionStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

function keep(way: string) {
  try {
    sessionStorage.setItem(KEY, way);
  } catch {
    // Without storage each page leads back to where its kind belongs.
  }
}

/** Anything on this site can write there, but it never leads out of these pages. */
const isPlace = (one: Partial<Place> | null): one is Place => typeof one?.label === "string" && typeof one.href === "string" && one.href.startsWith("/admin");
function wayFrom(text: string): Place[] {
  try {
    const way: unknown = JSON.parse(text);
    return Array.isArray(way) ? way.filter(isPlace) : [];
  } catch {
    return [];
  }
}

const pathOf = ({ href }: Place) => href.split("?")[0];

/** One of the lists with its filters. Older browsers do not know how many parts an address has (`size`). */
export const listPlace = (path: "/admin/history" | "/admin/people", address: URLSearchParams): Place =>
  ({ href: String(address) ? `${path}?${address}` : path, label: path === "/admin/people" ? "People" : "History" });

/** A list: the way begins here again. */
export const startWay = (place: Place) => keep(JSON.stringify([place]));
// It has names in it, and the next person to log in here may not be an admin.
onPersonChange(() => keep(""));

/** What lies before a page. Whoever comes to one of these again has gone back to it, so the way never goes round in circles. */
export function wayTo(here: Place, known: Place[]): Place[] {
  const at = known.findIndex((place) => pathOf(place) === pathOf(here));
  return at < 0 ? known : known.slice(0, at);
}

/**
 * The page somebody came from, however many cases and people they went through. `from` is known already for a case that was
 * opened from the desk. Nothing when they came straight to this one.
 */
export function useWayBack(here: Place, from?: Place): Place | undefined {
  const known = wayFrom(useSyncExternalStore(nothingToHear, stored, () => ""));
  const way = from ? [from] : wayTo(here, known);
  const next = JSON.stringify([...way, here].slice(-LONGEST));
  useEffect(() => keep(next), [next]);
  return way.at(-1);
}
