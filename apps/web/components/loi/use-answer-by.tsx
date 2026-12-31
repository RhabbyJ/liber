import { LOI_RESPONSE_HOURS } from "@liber/validators/src/loi-terms";
import { dateTime, endTime } from "../../lib/format";
import { tourEnd } from "../../lib/tour-times";
import type { Writing } from "../../server/loi/read";
import { useNow } from "../ui/time";

const HOUR = 3_600_000;
const answerBy = (now: Date) => new Date(now.getTime() + LOI_RESPONSE_HOURS * HOUR);

/** Until when the other person can answer a version that goes out now: "Sat, Dec 26, 11:00 AM PT". */
export const useAnswerBy = () => endTime(answerBy(useNow()));

export type Tour = Writing["tour"];

/** Whether the time to answer a version that goes out now is over before the two part again at this tour, or on the day before it. */
export function endsAtTour(tour: Tour, now: Date) {
  const end = answerBy(now).getTime();
  return tour !== null && end > Date.parse(tour.at) - 24 * HOUR && end < tourEnd(tour.at, tour.minutes).getTime();
}

/** A tour is when people make up their minds, so nobody should find out there that the time to answer has just run out. */
export function BesideTour({ tour }: { tour: Tour }) {
  return endsAtTour(tour, useNow()) ? <p>Your tour is {dateTime(tour!.at)}, and the time to reply runs out before it is over. You can also submit this after the tour. It stays saved until then.</p> : null;
}
