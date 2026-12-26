"use client";

import { useEffect } from "react";
import { stepNow } from "../../lib/history-step";

/** How far down the window was at each step of the browser's history. */
const places = new Map<string, number>();
/** Whoever does one of these goes their own way. */
const OWN_WAY = ["keydown", "pointerdown", "touchstart", "wheel"];
/** Milliseconds until a page counts as complete. */
const PATIENCE = 10_000;

/**
 * Back leads to the place where somebody left a page. The browser sees to that by itself, but it tries only once, and a page
 * whose answer is still on its way is too short then. This goes there as soon as the page has grown.
 *
 * And a page that is only read again stays where it is. Next.js (16.4) goes to its top instead when pushState() or
 * replaceState() has changed what stands behind the "?" since: to the router these are new parameters of another page.
 */
export function ScrollPlace() {
  useEffect(keepPlaces, []);
  return null;
}

export function keepPlaces() {
  const { document, location, navigation } = window;
  // Not every browser tells its steps. There it stays at the one try.
  if (!navigation) return;
  const isLongEnough = (top: number) => document.documentElement.scrollHeight - window.innerHeight > top - 1;
  let stop: (() => void) | null = null;

  const note = () => { if (!stop) places.set(stepNow(), window.scrollY); };
  /** A page that was long enough is left alone: the browser has gone there, or the page has another place in mind. */
  const goBack = () => {
    const [page, top] = [location.pathname, places.get(stepNow())];
    // With a "#place" in the address the browser goes to that instead, even on a page that only lay behind a dialog.
    if (top === undefined || (isLongEnough(top) && !location.hash)) return;
    const over = new AbortController();
    const grows = new ResizeObserver(() => {
      // It can lead on to another one by itself.
      const isHere = location.pathname === page;
      if (isHere) window.scrollTo(0, top);
      if (!isHere || isLongEnough(top)) stop?.();
    });
    const timer = setTimeout(() => stop?.(), PATIENCE);
    stop = () => {
      stop = null;
      over.abort();
      grows.disconnect();
      clearTimeout(timer);
    };
    for (const own of OWN_WAY) window.addEventListener(own, () => stop?.(), { passive: true, signal: over.signal });
    grows.observe(document.body);
  };
  /** The router writes the same address once more just before it scrolls, and nothing is painted in between. */
  const stay = () => {
    const top = window.scrollY;
    queueMicrotask(() => { if (top && !window.scrollY) window.scrollTo(0, top); });
  };
  const onStep = ({ from, navigationType }: Pick<NavigationCurrentEntryChangeEvent, "from" | "navigationType">) => {
    if (navigationType === "replace") {
      if (from.url === location.href) stay();
      return;
    }
    stop?.();
    // Added now it comes last, once the router has drawn what it has of that page.
    if (navigationType === "traverse") window.addEventListener("popstate", goBack, { once: true });
    else requestAnimationFrame(note);
  };

  note();
  navigation.addEventListener("currententrychange", onStep);
  window.addEventListener("scroll", note, { passive: true });
  return () => {
    stop?.();
    navigation.removeEventListener("currententrychange", onStep);
    window.removeEventListener("scroll", note);
  };
}
