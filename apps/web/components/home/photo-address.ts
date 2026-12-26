"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/** What lies over a home: all of its photos, one of them (the first is 0), or nothing. */
export type Shown = "all" | number | null;

const NAME = "photo";

/** What an address asks for. Somebody may have kept it since before photos were taken away. */
export function shownFrom(value: string | null, count: number): Shown {
  if (!value || !count) return null;
  if (value === "all") return "all";
  return /^[1-9]\d{0,3}$/.test(value) ? Math.min(Number(value), count) - 1 : null;
}

/**
 * Photos over a home have an address of their own, `?photo=12` or `?photo=all`. So Back closes them instead of leaving
 * the home, and after loading the page anew the same photo is there.
 */
export function usePhotoAddress(count: number) {
  const shown = shownFrom(useSearchParams().get(NAME), count);
  /** How many steps of the browser's history lead back to the home. None known after the page was loaded anew. */
  const steps = useRef(0);
  const leaving = useRef(false);
  /** What the photo on top was picked from. */
  const from = useRef<Shown>(null);

  useEffect(() => {
    const returned = () => {
      steps.current = Math.max(0, steps.current - 1);
      leaving.current = false;
    };
    window.addEventListener("popstate", returned);
    return () => window.removeEventListener("popstate", returned);
  }, []);

  function put(next: Shown, how: "pushState" | "replaceState") {
    const url = new URL(window.location.href);
    if (next === null) url.searchParams.delete(NAME);
    else url.searchParams.set(NAME, next === "all" ? next : String(next + 1));
    if (how === "pushState") steps.current += 1;
    window.history[how](null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  /** Away from what is on top. Of two quick presses the second would leave the home. */
  function back() {
    if (leaving.current) return;
    if (!steps.current) return put(null, "replaceState");
    leaving.current = true;
    window.history.back();
  }

  return {
    back,
    open(next: number) {
      from.current = shown;
      put(next, "pushState");
    },
    /** From one photo they lie below, if it was picked there. */
    openAll() {
      if (shown === null) put("all", "pushState");
      else if (from.current === "all" && steps.current) back();
      else put("all", "replaceState");
    },
    shown,
    /** On to another photo, which is no step to go back. Not once Back has closed them. */
    turn(next: number) {
      const now = shownFrom(new URLSearchParams(window.location.search).get(NAME), count);
      if (typeof now === "number" && now !== next) put(next, "replaceState");
    },
  };
}
