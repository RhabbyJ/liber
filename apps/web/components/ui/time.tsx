"use client";

import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { ago, dateTime, shortEndTime, timeLeft, timeSpan } from "../../lib/format";

// One clock for every age and countdown on the page. It ticks once a minute, and only while something shows it.
let now: Date | null = null;
/** How far the clock of this device is ahead of LiberDoor's, in ms. A few minutes are left alone. */
let ahead = 0;
const WRONG_MS = 2 * 60_000;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

/** What time it is, also where somebody has set the clock by hand instead of changing its time zone. For ends that LiberDoor decides. */
export const clockNow = () => Date.now() - ahead;

/** The server has just said that it was `at`. */
export function setClock(at: number) {
  const off = Date.now() - at;
  const next = Math.abs(off) > WRONG_MS ? off : 0;
  // It takes a moment until an answer is here, so it is never the same twice.
  if (Math.abs(next - ahead) < WRONG_MS) return;
  ahead = next;
  tick();
}

function tick() {
  now = new Date(clockNow());
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    now = new Date(clockNow());
    timer = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", tick);
  };
}

const Written = createContext<Date | null>(null);

/** Around everything: `at` is when the server wrote the page. */
export function Clock({ at, children }: { at: string; children: ReactNode }) {
  // The first moment counts. What is read again later shows in a page that has long been running on its own clock.
  const [written] = useState(() => new Date(at));
  return <Written value={written}>{children}</Written>;
}

/**
 * The current time, refreshed every minute. In the first picture of a page it is the moment at which the server wrote it, so
 * "5 min ago" stands there at once, and nothing changes its words when the scripts arrive.
 */
export function useNow(): Date {
  const written = useContext(Written);
  return useSyncExternalStore(subscribe, () => (now ??= new Date(clockNow())), () => written ?? new Date());
}

/** "5 min ago". The date itself shows on hover. `sentence`: in the middle of a line, "sent yesterday". */
export function Ago({ at, className, sentence = false }: { at: string; className?: string; sentence?: boolean }) {
  const text = ago(at, useNow());
  // Not every first letter: a month keeps its capital. A page that is built on the way ("next dev") tells its time twice, some seconds apart.
  return <time className={className} dateTime={at} suppressHydrationWarning title={dateTime(at)}>{sentence ? text.replace(/^(Just|Yesterday)/, (word) => word.toLowerCase()) : text}</time>;
}

/** "47 h left", or "Reply to Glen within 47 hours" with `what`. Red from `urgentHours` on. */
export function TimeLeft({ className, exact = false, over = "Expired", until, urgentHours = 6, what }: {
  className?: string;
  /** Also says when that is, for the next few days: "until Sat 11:00 AM PT". */
  exact?: boolean;
  /** What it says once the time is up. */
  over?: string;
  until: string;
  urgentHours?: number;
  what?: string;
}) {
  const now = useNow();
  const span = timeSpan(until, now);
  const text = what ? span && `${what} within ${span}` : timeLeft(until, now);
  const urgent = Date.parse(until) - now.getTime() < urgentHours * 3_600_000;
  return (
    <time className={className} data-urgent={urgent ? "" : undefined} dateTime={until} suppressHydrationWarning title={dateTime(until)}>
      {text || over}{exact && span ? <> <span className="meta">{what ? "by" : "until"} {shortEndTime(until)}</span></> : null}
    </time>
  );
}
