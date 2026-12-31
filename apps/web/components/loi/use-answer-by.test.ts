import { describe, expect, it } from "vitest";
import { endsAtTour } from "./use-answer-by";

const now = new Date("2026-12-26T18:00:00Z");
/** The time to answer ends 48 hours from now. */
const tour = (hours: number) => ({ at: new Date(now.getTime() + hours * 3_600_000).toISOString(), minutes: 60 });

describe("a tour beside the time to answer", () => {
  it("is worth a word when that time ends on the day before it or while it goes on", () => {
    expect([5, 46, 47.5, 60, 71].map((hours) => endsAtTour(tour(hours), now))).toEqual([false, false, true, true, true]);
    expect([endsAtTour(tour(73), now), endsAtTour(null, now)]).toEqual([false, false]);
  });
});
