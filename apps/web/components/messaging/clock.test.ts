import { describe, expect, it } from "vitest";
import { plainSpaces } from "../../lib/format";
import { dayInText, dayTitle, fullTime, listTime, nextOf, wholeDay } from "./clock";

const [la, tokyo] = ["America/Los_Angeles", "Asia/Tokyo"];
// Thu, Dec 24 2026, 9:30 AM in Los Angeles; Fri, Dec 25, 2:30 AM in Tokyo.
const now = new Date("2026-12-24T17:30:00Z");

describe("times in the list", () => {
  it.each([
    ["2026-12-24T17:29:00Z", "9:29 AM"], ["2026-12-24T08:00:00Z", "12:00 AM"], ["2026-12-24T07:59:00Z", "Yesterday"], ["2026-12-22T20:00:00Z", "Tue"],
    ["2026-12-18T20:00:00Z", "Fri"], ["2026-12-17T20:00:00Z", "Dec 17"], ["2025-12-30T20:00:00Z", "Dec 30, 2025"],
    // A clock that runs a little behind the server's.
    ["2026-12-24T17:31:00Z", "9:31 AM"],
  ])("%s is %s", (at, shown) => expect(plainSpaces(listTime(at, now, la))).toBe(shown));

  it("follow the reader's own clock", () => {
    expect(plainSpaces(listTime("2026-12-24T14:00:00Z", now, la))).toBe("6:00 AM");
    expect(listTime("2026-12-24T14:00:00Z", now, tokyo)).toBe("Yesterday");
  });
});

it("waits for the next moment only when it is near", () => {
  const [past, soon, later, far] = ["2026-12-24T17:00:00.000Z", "2026-12-24T18:00:00.000Z", "2026-12-25T17:29:00.000Z", "2026-12-25T17:30:00.000Z"];
  expect(nextOf([far, later, soon, past], now)).toBe(soon);
  expect(nextOf([far, later], now)).toBe(later);
  expect(nextOf([far, past], now)).toBeUndefined();
});

describe("days between messages", () => {
  it("are named by the calendar, also when a day has 23 or 25 hours", () => {
    expect(dayTitle("2026-12-24T09:00:00Z", now, la)).toBe("Today");
    // On paper.
    expect(plainSpaces(wholeDay("2026-12-24T09:00:00Z", la))).toBe("Thu, Dec 24, 2026");
    expect(dayTitle("2026-12-23T09:00:00Z", now, la)).toBe("Yesterday");
    expect(plainSpaces(dayTitle("2026-12-21T20:00:00Z", now, la))).toBe("Mon, Dec 21");
    expect(plainSpaces(dayTitle("2025-12-21T20:00:00Z", now, la))).toBe("Dec 21, 2025");
    // Clocks go back on Nov 1, 2026, so 24 hours before 11:30 PM it is 12:30 AM of the same day.
    expect(dayTitle("2026-10-31T19:00:00Z", new Date("2026-11-02T07:30:00Z"), la)).toBe("Yesterday");
    expect(plainSpaces(dayTitle("2026-03-08T07:30:00Z", new Date("2026-03-09T07:30:00Z"), la))).toBe("Sat, Mar 7");
  });

  it("have their year only when it is another one", () => {
    expect(plainSpaces(fullTime("2026-12-21T20:00:00Z", now, la))).toBe("Mon, Dec 21 at 12:00 PM");
    expect(plainSpaces(fullTime("2025-12-21T20:00:00Z", now, la))).toBe("Dec 21, 2025 at 12:00 PM");
    expect(["2026-12-24T09:00:00Z", "2026-12-23T09:00:00Z", "2026-12-21T20:00:00Z"].map((at) => plainSpaces(dayInText(at, now, la)))).toEqual(["today", "yesterday", "Mon, Dec 21"]);
  });
});
