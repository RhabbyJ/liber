import { describe, expect, it } from "vitest";
import { plainSpaces } from "../../lib/format";
import { byDay } from "./by-day";

describe("viewed buyers", () => {
  it("stand under the day they were opened, as it was in Los Angeles, the last one first", () => {
    const now = new Date("2027-01-01T20:00:00Z");
    const at = new Map([["a", "2026-12-30T20:00:00Z"], ["b", "2027-01-01T08:30:00Z"], ["c", "2027-01-01T07:30:00Z"], ["d", "2027-01-01T19:00:00Z"], ["e", "2026-12-30T21:00:00Z"]]);
    const days = byDay([...at.keys()].map((id) => ({ id })), at, now);
    expect(days.map(({ cards, title }) => [plainSpaces(title), cards.map(({ id }) => id).join("")])).toEqual([["Today", "db"], ["Yesterday", "c"], ["Dec 30, 2026", "ea"]]);
    expect(byDay([], at, now)).toEqual([]);
  });
});
