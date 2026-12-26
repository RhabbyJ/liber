import { dayKey } from "../../lib/format";
import { clashAt, isOff, tourEnd, tourName, tourState, type Tour } from "../../lib/tour-times";
import type { Chat } from "./chat";

// The page with all tours of somebody: which part of it a tour stands in, and in what order.

/** A tour with the chat it belongs to. */
export type MyTour = { chat: Chat; tour: Tour };

export type TourPage = {
  /** When the server read it. */
  asOf: string;
  /** In how many chats a tour took place. The page brings the newest of them. */
  past: number;
  tours: MyTour[];
};

type Parts = {
  /** Agreed for later, by the day in Los Angeles. */
  days: { day: string; tours: MyTour[] }[];
  /** Of each chat the last one that took place, newest first. */
  past: MyTour[];
  /** Agreed for today, or going on right now. */
  today: MyTour[];
  /** Times the reader has to choose from. */
  turn: MyTour[];
  /** Times nobody has answered: the reader's own, and all of them while the chat is on hold. */
  waiting: MyTour[];
};

/** When a tour begins, or the first of its times that can still be chosen. */
const beginOf = ({ slots, startsAt }: Tour, now: Date) => startsAt ?? (slots.find(({ at }) => new Date(at) > now) ?? slots[0]!).at;

export function partsOf(tours: MyTour[], now: Date): Parts {
  const parts: Parts = { days: [], past: [], today: [], turn: [], waiting: [] };
  const today = dayKey(now);
  for (const one of [...tours].sort((a, b) => beginOf(a.tour, now).localeCompare(beginOf(b.tour, now)))) {
    const { chat, tour } = one;
    const state = tourState(tour, now);
    if (state === "PROPOSED") (tour.by === "them" && chat.state.kind === "open" ? parts.turn : parts.waiting).push(one);
    else if (state === "DONE") parts.past.unshift(one);
    else if (state === "CONFIRMED" || isOff(tour, now)) {
      const day = dayKey(tour.startsAt!);
      if (day <= today) parts.today.push(one);
      else if (parts.days.at(-1)?.day === day) parts.days.at(-1)!.tours.push(one);
      else parts.days.push({ day, tours: [one] });
    }
  }
  parts.past = parts.past.filter(({ chat }, index) => parts.past.findIndex((other) => other.chat.id === chat.id) === index);
  return parts;
}

/** When a tour begins or ends and when a time can no longer be chosen. The page changes at these moments, for useClock(). */
export const momentsOf = (tours: MyTour[]) => tours.flatMap(({ tour: { minutes, slots, startsAt } }) => (
  startsAt ? [startsAt, tourEnd(startsAt, minutes).toISOString()] : slots.map(({ at }) => at)));

/** Another agreed tour that overlaps with this one, see tourName(). */
export function clashOf({ chat, tour }: MyTour, tours: MyTour[], now: Date) {
  const others = tours.filter((other) => other.chat.id !== chat.id && tourState(other.tour, now) === "CONFIRMED");
  return clashAt(tour.startsAt!, tour.minutes, others.map(({ chat: { home, person, role }, tour: { minutes, startsAt } }) => (
    { at: startsAt!, minutes, name: tourName(role, { home: home.name, person: person.name }) })))?.name;
}
