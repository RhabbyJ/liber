import { together } from "../../lib/format";

// When a message came is told by the reader's own clock, as in every messenger. Tours and deadlines are in Los Angeles,
// see lib/tour-times.ts.

type Moment = Date | string;
const made = new Map<string, Intl.DateTimeFormat>();

function show(at: Moment, zone: string, options: Intl.DateTimeFormatOptions) {
  const key = zone + JSON.stringify(options);
  if (!made.has(key)) made.set(key, new Intl.DateTimeFormat("en-US", { timeZone: zone, ...options }));
  return together(made.get(key)!.format(new Date(at)));
}

/** "3:40 PM" */
export const timeOf = (at: Moment, zone: string) => show(at, zone, { hour: "numeric", minute: "2-digit" });
/** "Thu, Dec 24" */
const weekdayOf = (at: Moment, zone: string) => show(at, zone, { day: "numeric", month: "short", weekday: "short" });
const yearOf = (at: Moment, zone: string) => show(at, zone, { year: "numeric" });

/** The day as a number that counts up by one per day, so that days can be compared. */
export function dayOf(at: Moment, zone: string) {
  const [month, day, year] = show(at, zone, { day: "numeric", month: "numeric", year: "numeric" }).split("/").map(Number);
  return Date.UTC(year!, month! - 1, day) / 86_400_000;
}

/** "Thu, Dec 24", "Dec 24, 2025" */
const dateOf = (at: Moment, now: Date, zone: string) =>
  (yearOf(at, zone) === yearOf(now, zone) ? weekdayOf(at, zone) : show(at, zone, { day: "numeric", month: "short", year: "numeric" }));

/** Between the messages of two days: "Today", "Yesterday", "Thu, Dec 24", and the year once it is another one. */
export function dayTitle(at: Moment, now: Date, zone: string) {
  const away = dayOf(now, zone) - dayOf(at, zone);
  return away === 0 ? "Today" : away === 1 ? "Yesterday" : dateOf(at, now, zone);
}
/** "Thu, Dec 24, 2026": on paper, where nobody knows any more when today was. */
export const wholeDay = (at: Moment, zone: string) => show(at, zone, { day: "numeric", month: "short", weekday: "short", year: "numeric" });
/** The same inside a sentence: "today", "yesterday", "Thu, Dec 24". */
export const dayInText = (at: Moment, now: Date, zone: string) => dayTitle(at, now, zone).replace(/^(Today|Yesterday)$/, (day) => day.toLowerCase());

/** In the list: "3:40 PM", "Yesterday", "Mon", "Dec 3", "Dec 3, 2025". */
export function listTime(at: Moment, now: Date, zone: string) {
  const away = dayOf(now, zone) - dayOf(at, zone);
  if (away <= 0) return timeOf(at, zone);
  if (away === 1) return "Yesterday";
  if (away < 7) return show(at, zone, { weekday: "short" });
  return show(at, zone, { day: "numeric", month: "short", ...(yearOf(at, zone) === yearOf(now, zone) ? {} : { year: "numeric" }) });
}

/**
 * The next of these moments, when it is less than a day away. A page that waits for it looks at the clock every minute
 * anyway, and a browser's timer for something weeks ahead goes off at once.
 */
export const nextOf = (moments: string[], now: Date) => moments
  .filter((at) => new Date(at) > now && Date.parse(at) - now.getTime() < 86_400_000)
  .sort((one, other) => Date.parse(one) - Date.parse(other))[0];

/** "Thu, Dec 24 at 3:40 PM", "Dec 24, 2025 at 3:40 PM" */
export const fullTime = (at: Moment, now: Date, zone: string) => `${dateOf(at, now, zone)} at ${timeOf(at, zone)}`;
