import { useEffect, useState, useSyncExternalStore } from "react";
import { TIME_ZONE } from "../../lib/format";
import { clockNow, useNow } from "../ui/time";
import { nextOf } from "./clock";

const never = () => () => {};

/** The reader's time zone. The server doesn't know it, so the first picture of a page is on a clock in Los Angeles. */
export const useZone = () => useSyncExternalStore(never, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => TIME_ZONE);

/**
 * The time, and the reader's time zone. It moves on once a minute, and exactly at each of `ends`: then something is over, and
 * nobody should be offered it a moment longer.
 */
export function useClock(ends: string[] = []) {
  const zone = useZone();
  const minute = useNow();
  const [over, setOver] = useState(minute);
  const now = over > minute ? over : minute;
  const next = nextOf(ends, now);
  useEffect(() => {
    if (!next) return;
    const timer = setTimeout(() => setOver(new Date(next)), Date.parse(next) - clockNow());
    return () => clearTimeout(timer);
  }, [next]);
  return { now, zone };
}
