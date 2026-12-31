import { TOUR_NOTICE_MINUTES } from "@liber/validators";
import { clock, dayKey, listOf, TIME_ZONE, together, weekday } from "./format";

// Tours happen in Los Angeles, so people choose and read times on a Los Angeles clock, wherever they are.

/** A proposal and what became of it, as one of the two people sees it. */
export type Tour = {
  by: "me" | "them";
  /** Who answered it or called it off. Null when nobody did: the times passed, or the chat ended. */
  decidedBy: "me" | "them" | null;
  id: string;
  minutes: number;
  slots: TourSlot[];
  /** The time that was agreed. */
  startsAt: string | null;
  /** What the seller wrote last about how to get in, for a tour both agreed on. */
  wayIn?: string;
  status: "CANCELLED" | "CONFIRMED" | "DECLINED" | "DONE" | "PROPOSED" | "REPLACED";
};
export type TourSlot = {
  at: string;
  /** Another tour the reader has at that time, see tourName(). */
  clash?: string;
};
/** When somebody already has a tour, and what they call it. */
export type Busy = { at: string; minutes: number; name: string };

/** "tour of 1248 Sample Grove" for a buyer, who goes to a home. "tour with Maya R." for the seller of it, to whom somebody comes. */
export const tourName = (role: "BUYER" | "SELLER", { home, person }: { home: string; person: string }) => (role === "BUYER" ? `tour of ${home}` : `tour with ${person}`);

/** How the seller's message begins that also stands on the tour. A ready-made line starts it. */
export const WAY_IN = "How to get in: ";

type Moment = Date | string;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** So many days after a tour the chat is still about it. */
export const TOURED_DAYS = 3;

const pacific = new Intl.DateTimeFormat("en-US", {
  day: "2-digit", hour: "2-digit", hourCycle: "h23", minute: "2-digit", month: "2-digit", timeZone: TIME_ZONE, year: "numeric",
});
const longDay = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", timeZone: TIME_ZONE, weekday: "long" });

/** What a clock in Los Angeles shows: "2026-12-26T14:30". */
export function pacificClock(at: Moment) {
  const part = Object.fromEntries(pacific.formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
  return `${part.year}-${part.month}-${part.day}T${part.hour}:${part.minute}`;
}

/**
 * The moment at which a clock in Los Angeles shows this. Null for a day that does not exist and for the hour that is
 * skipped in March; the hour that comes twice in November means the first one.
 */
export function fromPacificClock(shown: string): Date | null {
  const asUtc = Date.parse(`${shown}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  for (const hoursBehind of [7, 8]) {
    const at = new Date(asUtc + hoursBehind * 60 * MINUTE);
    if (pacificClock(at) === shown) return at;
  }
  return null;
}

/** The next days in Los Angeles, today first, as "2026-12-24". */
export function tourDays(now: Date, count: number) {
  const [year, month, day] = dayKey(now).split("-").map(Number);
  return Array.from({ length: count }, (_, index) => new Date(Date.UTC(year, month - 1, day + index)).toISOString().slice(0, 10));
}

/** The half hours somebody can choose, by the part of the day they are in. */
export const TOUR_HOURS = [
  { clocks: halfHours(8, 12), label: "Morning" },
  { clocks: halfHours(12, 17), label: "Afternoon" },
  { clocks: halfHours(17, 20), label: "Evening" },
];

function halfHours(from: number, to: number) {
  return Array.from({ length: (to - from) * 2 }, (_, index) => `${String(from + Math.floor(index / 2)).padStart(2, "0")}:${index % 2 ? "30" : "00"}`);
}

/** Whether a tour can still be set for this moment. */
export const inTime = (at: Moment, now: Date) => new Date(at).getTime() >= now.getTime() + TOUR_NOTICE_MINUTES * MINUTE;
export const tourEnd = (startsAt: Moment, minutes: number) => new Date(new Date(startsAt).getTime() + minutes * MINUTE);

/** The tour that overlaps with one at this moment, if there is one. */
export function clashAt(at: Moment, minutes: number, busy: Busy[]) {
  const start = new Date(at).getTime();
  return busy.find((other) => start < tourEnd(other.at, other.minutes).getTime() && new Date(other.at).getTime() < start + minutes * MINUTE);
}

/** "2 PM", "2:30 PM" */
export const shortClock = (at: Moment) => clock(at).replace(":00", "");

/**
 * "today 2 PM", "tomorrow 2 PM", "Sat 2 PM", "Dec 31, 2 PM": when a tour is, in as few words as possible, with " PT" for a
 * reader whose own clock shows another time.
 */
export function tourWhen(at: Moment, now: Date, zone: string) {
  const days = tourDays(now, 7);
  const away = days.indexOf(dayKey(at));
  const [name, date] = weekday(at).split(/,\s/);
  const time = shortClock(at) + (ownClock(at, zone) ? "\u00a0PT" : "");
  return away === 0 ? `today ${time}` : away === 1 ? `tomorrow ${time}` : away > 1 ? `${name} ${time}` : `${date}, ${time}`;
}

/** The end of an invite, after "by" or "until": "2 PM today", "2 PM tomorrow", "Sat 2 PM", "Dec 31, 2 PM", with " PT" as a tour. */
export const untilWhen = (at: Moment, now: Date, zone: string) => tourWhen(at, now, zone).replace(/^(today|tomorrow) (.+)$/, "$2 $1");

/** "Today", "Tomorrow", "Saturday, January 2": the heading of a day with tours. */
export const tourDay = (at: Moment, now: Date) => ["Today", "Tomorrow"][tourDays(now, 2).indexOf(dayKey(at))] ?? longDay.format(new Date(at));

/** "Sat, Dec 26 at 10:00 AM or 2:30 PM PT" */
export function timesText(times: Moment[]) {
  const days: { clocks: string[]; day: string }[] = [];
  for (const at of times) {
    const day = weekday(at);
    if (days.at(-1)?.day === day) days.at(-1)!.clocks.push(clock(at));
    else days.push({ clocks: [clock(at)], day });
  }
  return `${listOf(days.map(({ clocks, day }) => `${day} at ${listOf(clocks, "or")}`), "or")}\u00a0PT`;
}

/** Taking back times nobody had agreed to is not the same as calling off a tour. */
export const tookBack = (who: string) => `${who === "you" ? "You" : who} took the suggestion back.`;

/** What a clock in the reader's zone shows at that moment, "6:30 PM" or "Fri 12:30 AM", or "" when it shows the same as in Los Angeles. */
export function ownClock(at: Moment, zone: string) {
  const show = (timeZone: string) => {
    const moment = new Date(at);
    return [
      new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(moment),
      together(new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(moment)),
    ];
  };
  const [[day, time], [theirDay, theirTime]] = [show(zone), show(TIME_ZONE)];
  if (day === theirDay && time === theirTime) return "";
  return day === theirDay ? time : `${day}\u00a0${time}`;
}

/** "30 min", "1 hour", "1.5 hours" */
export const lengthText = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${minutes / 60} ${minutes === 60 ? "hour" : "hours"}`);

/** Where a tour stands at this moment. A time that has passed counts at once, before the job that closes it has run. */
export function tourState({ decidedBy, minutes, slots, startsAt, status }: Omit<Tour, "by" | "id">, now: Date): "missed" | Tour["status"] {
  if (status === "CONFIRMED" && tourEnd(startsAt!, minutes) <= now) return "DONE";
  // Times that nobody has picked are called off by the job. No person did that.
  const isOpen = status === "PROPOSED" || (status === "CANCELLED" && !startsAt && !decidedBy);
  return isOpen && slots.every(({ at }) => new Date(at) <= now) ? "missed" : status;
}

/** A tour that was agreed and then called off, until it would be over: nobody should go there who has not heard of it. */
export const isOff = ({ minutes, startsAt, status }: Pick<Tour, "minutes" | "startsAt" | "status">, now: Date) =>
  status === "CANCELLED" && startsAt !== null && tourEnd(startsAt, minutes) > now;

/** Whether it is less than a day until this moment, and not over. */
export const isSoon = (at: Moment, now: Date) => {
  const left = new Date(at).getTime() - now.getTime();
  return left > 0 && left < DAY;
};
