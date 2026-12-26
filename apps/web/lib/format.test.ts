import { describe, expect, it, vi } from "vitest";
import {
  ago, besideStreet, clock, countOf, date, dateTime, dayKey, dayName, endTime, listOf, money, moneyRange, plainSpaces, shortEndTime, shortMoney, timeLeft, timeSpan, zonedClock,
} from "./format";

const now = new Date("2026-12-24T20:00:00Z"); // noon in Los Angeles
const before = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

describe("money", () => {
  it.each([[850_000, "$850K"], [999_499, "$999K"], [999_999, "$1M"], [1_150_000, "$1.15M"], [1_200_000, "$1.2M"], [1_125_000, "$1.125M"], [1_075_000, "$1.075M"], [12_345_000, "$12.345M"], [900, "$900"]])("%d is %s", (value, text) => {
    expect(shortMoney(value)).toBe(text);
  });
  it("writes ranges and lists", () => {
    expect(money(1_250_000)).toBe("$1,250,000");
    expect([moneyRange(900_000, 1_200_000), moneyRange(null, 1_200_000), moneyRange(900_000, null), moneyRange(null, null), moneyRange(1_200_000, 1_200_000)])
      .toEqual(["$900K to $1.2M", "Up to $1.2M", "From $900K", "", "$1.2M"]);
    expect([countOf(1, "buyer"), countOf(1_204, "buyer"), listOf(["a"]), listOf(["a", "b", "c"], "or")]).toEqual(["1 buyer", "1,204 buyers", "a", "a, b or c"]);
  });
});

it("keeps a house number on the line of its street", () => {
  expect(besideStreet("Buyers for 905 Sample Court, Unit 4")).toBe("Buyers for 905\u00a0Sample Court, Unit 4");
  expect(besideStreet("Buyers for 12-B Oak St")).toBe("Buyers for 12-B\u00a0Oak St");
  for (const same of ["Buyers for your condo in Burbank", "Home buyers in 90041", "Home buyers in Los Angeles County"]) expect(besideStreet(same)).toBe(same);
});

describe("time", () => {
  it("is Los Angeles time, whoever reads it", () => {
    const late = "2026-12-25T07:30:00Z";
    expect([dateTime(late), zonedClock(late), date(late)].map(plainSpaces)).toEqual(["Thu, Dec 24 at 11:30 PM PT", "11:30 PM PT", "Dec 24, 2026"]);
    expect([late, "2026-12-24T07:30:00Z", "2026-12-02T20:00:00Z", "2025-01-02T20:00:00Z"].map((at) => plainSpaces(dayName(at, now)))).toEqual(["Today", "Yesterday", "Wed, Dec 2", "Jan 2, 2025"]);
    expect([endTime("2026-12-26T19:00:00Z"), shortEndTime("2026-12-26T19:00:00Z")].map(plainSpaces)).toEqual(["Sat, Dec 26, 11:00 AM PT", "Sat 11:00 AM PT"]);
  });
  it("keeps a day and a time of day on one line each, wherever it ends", () => {
    const at = "2026-12-26T19:00:00Z";
    const pieces = (text: string) => text.split(" ").map(plainSpaces);
    expect(pieces(dateTime(at))).toEqual(["Sat, Dec 26", "at", "11:00 AM PT"]);
    expect(pieces(endTime(at))).toEqual(["Sat, Dec 26,", "11:00 AM PT"]);
    expect([date(at), shortEndTime(at), dayName(at, now), ago("2026-12-03T20:00:00Z", now)].map((text) => pieces(text).length)).toEqual([1, 1, 1, 1]);
  });
  it("counts days by the calendar, also when the clocks change", () => {
    const at = (day: string, time: string, behind: number) => new Date(`${day}T${time}:00-0${behind}:00`);
    // The clocks went forward on Sunday, March 14, 2027. Just after midnight on Monday, 24 hours ago was still Saturday.
    const monday = at("2027-03-15", "00:30", 7);
    expect([dayName(at("2027-03-14", "20:00", 7), monday), dayName(at("2027-03-13", "20:00", 8), monday)].map(plainSpaces)).toEqual(["Yesterday", "Sat, Mar 13"]);
    // They went back on Sunday, November 1, 2026, which had 25 hours.
    const sunday = at("2026-11-01", "23:50", 8);
    expect([dayName(at("2026-10-31", "20:00", 7), sunday), ago(at("2026-11-01", "00:10", 7), sunday)]).toEqual(["Yesterday", "24 h ago"]);
  });
  it("writes the same in every browser", () => {
    expect(dayKey("2026-01-02T07:30:00Z")).toBe("2026-01-01");
    const here = clock("2026-12-24T23:40:00Z");
    // As Safari does it.
    const safari = vi.spyOn(Intl.DateTimeFormat.prototype as { format: unknown }, "format", "get").mockReturnValue(() => "3:40\u202fPM");
    expect(clock(now)).toBe(here);
    safari.mockRestore();
    expect(plainSpaces(here)).toBe("3:40 PM");
  });
  it("says how long ago and how long still", () => {
    expect([0, 5, 200, 1_500, 4 * 1_440, 30 * 1_440].map((minutes) => plainSpaces(ago(before(minutes), now)))).toEqual(["Just now", "5 min ago", "3 h ago", "Yesterday", "4 days ago", "Nov 24"]);
    // Counted by the calendar: 37 hours before noon it was still the day before yesterday.
    expect([37 * 60, 7 * 1_440].map((minutes) => plainSpaces(ago(before(minutes), now)))).toEqual(["2 days ago", "Dec 17"]);
    expect([-1, -90, -47 * 60, -5 * 1_440, 1].map((minutes) => timeLeft(before(minutes), now))).toEqual(["1 min left", "1 h left", "47 h left", "5 days left", ""]);
    expect([-1, -35, -60, -47 * 60, -5 * 1_440, 1].map((minutes) => timeSpan(before(minutes), now))).toEqual(["1 minute", "35 minutes", "1 hour", "47 hours", "5 days", ""]);
  });
});
