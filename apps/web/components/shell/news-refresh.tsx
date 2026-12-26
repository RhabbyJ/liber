"use client";

import { useEffect } from "react";
import { useLive } from "../../lib/live";
import { useRefreshBelow } from "../ui/overlay";

/**
 * Reads the page again when the bell has something newer than it, so that the two never contradict each other. For what
 * changes with a notice only, and for the map: every reading of it is a search, and counts as having looked at the buyers
 * in it. So it waits until somebody has the window in front of them.
 */
export function NewsRefresh({ asOf }: { asOf: string }) {
  const refresh = useRefreshBelow();
  const newest = useLive().recent[0]?.createdAt ?? "";
  const isBehind = newest > asOf;
  useEffect(() => {
    if (!isBehind) return;
    const look = () => {
      if (document.visibilityState !== "visible") return;
      stop();
      refresh();
    };
    const stop = () => document.removeEventListener("visibilitychange", look);
    document.addEventListener("visibilitychange", look);
    look();
    return stop;
  }, [isBehind, newest, refresh]);
  return null;
}
