"use client";

import { useEffect } from "react";
import { pageOf } from "../../lib/internal-path";
import { useLive } from "../../lib/live";
import { markPagesRead } from "../../lib/notification-client";

/**
 * Whatever leads to one of these pages is read as soon as somebody looks at this one, also what arrives while they do.
 * `pages` are addresses with a space between them.
 */
export function useSeen(pages: string) {
  const { recent } = useLive();
  const all = pages.split(" ");
  const arrived = recent.find((item) => !item.read && all.includes(pageOf(item.href)))?.id;
  useEffect(() => {
    // Mostly that is now, but a page can also lie behind another tab or window.
    const look = () => {
      if (document.visibilityState !== "visible" || !document.hasFocus()) return;
      stop();
      markPagesRead(pages.split(" "));
    };
    const stop = () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    look();
    return stop;
  }, [arrived, pages]);
}

/**
 * Names what a page shows besides itself: an invite that says everything its chat would say, a letter with all its versions.
 * Notices that lead there are read, and nothing is announced about them (components/shell/live-activity.tsx).
 */
export function Shows({ pages }: { pages: string[] }) {
  const all = pages.join(" ");
  useSeen(all);
  return <span data-shows={all} hidden />;
}
