// The limits of a tour proposal. No zod in here: the browser loads this file.

/** The most times one proposal offers. */
export const TOUR_TIMES_MAX = 3;
export const TOUR_NOTE_MAX = 500;
/** How soon a tour can begin, and how many days there are to choose from. */
export const TOUR_NOTICE_MINUTES = 30;
export const TOUR_DAYS_AHEAD = 60;

export const TOUR_LENGTHS = [
  { label: "30 min", value: 30 },
  { label: "1 hour", value: 60 },
  { label: "1.5 hours", value: 90 },
  { label: "2 hours", value: 120 },
] as const;
export type TourMinutes = (typeof TOUR_LENGTHS)[number]["value"];
