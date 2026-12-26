import { describe, expect, it } from "vitest";
import { plainSpaces } from "./format";
import { clashAt, fromPacificClock, isOff, ownClock, pacificClock, timesText, tourDay, tourDays, tourState, tourWhen, untilWhen, type Tour } from "./tour-times";

const at = (shown: string) => fromPacificClock(shown)?.toISOString();
const [losAngeles, newYork] = ["America/Los_Angeles", "America/New_York"];

describe("Los Angeles clocks", () => {
  it("knows winter and summer time", () => {
    expect(at("2026-12-26T14:30")).toBe("2026-12-26T22:30:00.000Z");
    expect(at("2026-07-04T14:30")).toBe("2026-07-04T21:30:00.000Z");
    expect(pacificClock("2026-12-27T07:59:00Z")).toBe("2026-12-26T23:59");
  });

  it("refuses the hour that is skipped and days that do not exist, and takes the first of an hour that comes twice", () => {
    expect(at("2027-03-14T02:30")).toBeUndefined();
    expect(at("2027-03-14T03:00")).toBe("2027-03-14T10:00:00.000Z");
    expect(at("2027-02-30T10:00")).toBeUndefined();
    expect(at("2026-11-01T01:30")).toBe("2026-11-01T08:30:00.000Z");
  });

  it("counts days across the end of a month and the night of a clock change", () => {
    expect(tourDays(new Date("2027-01-31T07:30:00Z"), 3)).toEqual(["2027-01-30", "2027-01-31", "2027-02-01"]);
    expect(tourDays(new Date("2026-11-01T06:00:00Z"), 3)).toEqual(["2026-10-31", "2026-11-01", "2026-11-02"]);
  });

  it("names a day once for all its times, and a line never ends within a date", () => {
    const text = timesText(["2026-12-26T10:00", "2026-12-26T14:30", "2026-12-27T09:00"].map((shown) => at(shown)!));
    expect(plainSpaces(text)).toBe("Sat, Dec 26 at 10:00 AM or 2:30 PM or Sun, Dec 27 at 9:00 AM PT");
    expect(text.split(" ").map(plainSpaces)).toEqual(["Sat, Dec 26", "at", "10:00 AM", "or", "2:30 PM", "or", "Sun, Dec 27", "at", "9:00 AM PT"]);
  });

  it("says when in as few words as needed", () => {
    const now = new Date("2026-12-24T20:00:00Z");
    const times = ["2026-12-24T14:00", "2026-12-25T09:30", "2026-12-27T14:00", "2026-12-31T14:00"].map((shown) => fromPacificClock(shown)!);
    expect(times.map((time) => plainSpaces(tourWhen(time, now, losAngeles)))).toEqual(["today 2 PM", "tomorrow 9:30 AM", "Sun 2 PM", "Dec 31, 2 PM"]);
    expect(times.map((time) => plainSpaces(untilWhen(time, now, losAngeles)))).toEqual(["2 PM today", "9:30 AM tomorrow", "Sun 2 PM", "Dec 31, 2 PM"]);
    // Whoever has another clock reads which one is meant.
    expect(times.map((time) => plainSpaces(tourWhen(time, now, newYork)))).toEqual(["today 2 PM PT", "tomorrow 9:30 AM PT", "Sun 2 PM PT", "Dec 31, 2 PM PT"]);
    // Late on the evening before the clocks change, and with that the shortest day.
    const evening = fromPacificClock("2027-03-13T23:30")!;
    expect(["2027-03-13T23:45", "2027-03-14T00:15", "2027-03-14T23:45", "2027-03-15T00:15"].map((shown) => tourDay(fromPacificClock(shown)!, evening)))
      .toEqual(["Today", "Tomorrow", "Tomorrow", "Monday, March 15"]);
  });

  it("adds the reader's own clock only when it differs", () => {
    const tour = fromPacificClock("2026-12-26T21:30")!;
    expect(ownClock(tour, "America/Los_Angeles")).toBe("");
    expect(ownClock(tour, "America/Tijuana")).toBe("");
    expect(plainSpaces(ownClock(tour, "America/Denver"))).toBe("10:30 PM");
    expect(plainSpaces(ownClock(tour, "America/New_York"))).toBe("Sun 12:30 AM");
  });
});

describe("tours", () => {
  const start = "2026-12-26T22:00:00.000Z";

  it("clash when they overlap, not when one follows the other", () => {
    const busy = [{ at: start, minutes: 60, name: "tour of 20 Team Terrace" }];
    expect(clashAt("2026-12-26T22:30:00Z", 30, busy)?.name).toBe("tour of 20 Team Terrace");
    expect(clashAt("2026-12-26T21:30:00Z", 60, busy)?.name).toBe("tour of 20 Team Terrace");
    expect(clashAt("2026-12-26T23:00:00Z", 30, busy)).toBeUndefined();
    expect(clashAt("2026-12-26T21:30:00Z", 30, busy)).toBeUndefined();
  });

  it("are over when their time is, not when a job gets to them", () => {
    const at = (time: string, status: Tour["status"], more: Partial<Tour> = {}) => (
      tourState({ decidedBy: null, minutes: 30, slots: [{ at: start }, { at: "2026-12-27T22:00:00.000Z" }], startsAt: null, status, ...more }, new Date(time)));
    expect(at("2026-12-26T22:29:00Z", "CONFIRMED", { startsAt: start })).toBe("CONFIRMED");
    expect(at("2026-12-26T22:30:00Z", "CONFIRMED", { startsAt: start })).toBe("DONE");
    expect(at("2026-12-27T00:00:00Z", "PROPOSED")).toBe("PROPOSED");
    expect(at("2026-12-28T00:00:00Z", "PROPOSED")).toBe("missed");
    // The job closes them like something that was called off. That is not the same as a person who takes them back.
    expect(at("2026-12-28T00:00:00Z", "CANCELLED")).toBe("missed");
    expect(at("2026-12-27T00:00:00Z", "CANCELLED")).toBe("CANCELLED"); // the chat ended with them
    expect(at("2026-12-28T00:00:00Z", "CANCELLED", { decidedBy: "them" })).toBe("CANCELLED");
    expect(at("2026-12-28T00:00:00Z", "CANCELLED", { startsAt: start })).toBe("CANCELLED");
  });

  it("that were called off stay in sight until they would be over", () => {
    const off = (status: Tour["status"], time: string, startsAt: string | null = start) => isOff({ minutes: 30, startsAt, status }, new Date(time));
    expect(off("CANCELLED", "2026-12-26T22:29:00Z")).toBe(true);
    expect(off("CANCELLED", "2026-12-26T22:30:00Z")).toBe(false);
    expect(off("CONFIRMED", "2026-12-26T22:29:00Z")).toBe(false);
    expect(off("CANCELLED", "2026-12-26T21:00:00Z", null)).toBe(false);
  });
});
