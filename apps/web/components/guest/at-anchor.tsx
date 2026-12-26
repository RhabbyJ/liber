"use client";

import { useEffect, useLayoutEffect } from "react";

const goThere = () => document.getElementById(location.hash.slice(1))?.scrollIntoView();

/** The steps of the browser's history that have been here before, since the site was loaded. */
const seen = new Set<string>();

/**
 * Whether somebody comes here for the first time. After Back, which leaves a step ahead, they go where they were
 * (shell/scroll-place.tsx). When the site has just loaded, the browser may have gone to the place already, or to where they
 * were before a reload.
 */
function isNew() {
  const { activation, canGoForward, currentEntry } = window.navigation ?? {};
  const step = currentEntry?.key;
  if (canGoForward || (step && seen.has(step))) return false;
  if (step) seen.add(step);
  return step !== activation?.entry.key || !window.scrollY;
}

/**
 * For a page that is linked to with a "#place" from inside the site. Next.js looks for the place while the skeleton is
 * still there, does not find it, and leaves the window where it was on the page before. This goes there once the page
 * itself has come. It also goes back there when the same link is pressed again after scrolling away, for which Next.js
 * does nothing.
 */
export function AtAnchor() {
  useLayoutEffect(() => { if (isNew()) goThere(); }, []);
  useEffect(() => {
    const again = ({ target }: MouseEvent) => {
      if (location.hash && target instanceof Element && target.closest("a")?.href === location.href) goThere();
    };
    document.addEventListener("click", again);
    return () => document.removeEventListener("click", again);
  }, []);
  return null;
}
