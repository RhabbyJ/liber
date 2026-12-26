import { describe, expect, it } from "vitest";
import { fromPacificClock, type Tour } from "../../lib/tour-times";
import type { Chat } from "./chat";
import { clashOf, momentsOf, partsOf, type MyTour } from "./tour-parts";

const at = (shown: string) => fromPacificClock(shown)!.toISOString();
const chat = (id: string, more: Partial<Chat> = {}) => ({ home: { name: `Home of ${id}` }, id, person: { name: id }, role: "BUYER", state: { kind: "open" }, tours: [], ...more }) as unknown as Chat;
/** A tour in the conversation of the same name, an hour long. `times` are what a clock in Los Angeles shows. */
function tour(id: string, status: Tour["status"], times: string | string[], more: Partial<Tour> = {}, about: Partial<Chat> = {}): MyTour {
  const slots = [times].flat().map((shown) => ({ at: at(shown) }));
  const one: Tour = { by: "them", decidedBy: null, id, minutes: 60, slots, startsAt: status === "PROPOSED" ? null : slots[0]!.at, status, ...more };
  return { chat: chat(id, { tours: ["CONFIRMED", "PROPOSED"].includes(status) ? [one] : [], ...about }), tour: one };
}
/** The parts of the page by the names of the tours in them. */
function shown(tours: MyTour[], clock: string) {
  const { days, ...rest } = partsOf(tours, new Date(at(clock)));
  const names = (some: MyTour[]) => some.map(({ tour: { id } }) => id);
  return { ...Object.fromEntries(Object.entries(rest).map(([part, some]) => [part, names(some)])), days: days.map(({ day, tours: some }) => [day, ...names(some)]) };
}

describe("where a tour stands", () => {
  it("is by what is to be done about it, the next one first", () => {
    const tours = [
      tour("later", "CONFIRMED", "2027-01-02T14:00"), tour("noon", "CONFIRMED", "2027-01-02T12:00"), tour("friday", "CONFIRMED", "2026-12-25T10:00"),
      tour("running", "CONFIRMED", "2026-12-24T08:30"), tour("evening", "CONFIRMED", "2026-12-24T18:00"),
      tour("choose", "PROPOSED", ["2026-12-24T08:00", "2026-12-28T10:00"]), tour("choose first", "PROPOSED", "2026-12-26T10:00"),
      tour("asked", "PROPOSED", "2026-12-26T10:00", { by: "me" }), tour("on hold", "PROPOSED", "2026-12-27T10:00", {}, { state: { kind: "hold" } }),
      tour("missed", "PROPOSED", "2026-12-24T08:00"), tour("over", "CONFIRMED", "2026-12-24T07:00"), tour("done", "DONE", "2026-12-20T10:00"),
    ];
    expect(shown(tours, "2026-12-24T09:00")).toEqual({
      days: [["2026-12-25", "friday"], ["2027-01-02", "noon", "later"]],
      past: ["over", "done"],
      today: ["running", "evening"],
      turn: ["choose first", "choose"],
      waiting: ["asked", "on hold"],
    });
  });

  it("keeps what was called off until its time is over", () => {
    const off = [tour("today", "CANCELLED", "2026-12-24T18:00"), tour("friday", "CANCELLED", "2026-12-25T10:00")];
    expect(shown(off, "2026-12-24T18:59")).toMatchObject({ days: [["2026-12-25", "friday"]], past: [], today: ["today"] });
    expect(shown(off, "2026-12-24T19:00")).toMatchObject({ days: [["2026-12-25", "friday"]], past: [], today: [] });
    // Times that were taken back or declined never were a tour.
    expect(shown([tour("no", "DECLINED", "2026-12-25T10:00", { startsAt: null }), tour("back", "CANCELLED", "2026-12-25T10:00", { startsAt: null })], "2026-12-24T09:00"))
      .toEqual({ days: [], past: [], today: [], turn: [], waiting: [] });
  });

  it("names a conversation once among the past ones, with its last tour", () => {
    const again = tour("second visit", "DONE", "2026-12-22T10:00", {}, { id: "same" });
    const before = tour("first visit", "DONE", "2026-12-12T10:00", {}, { id: "same" });
    expect(shown([before, tour("other", "DONE", "2026-12-20T10:00"), again], "2026-12-24T09:00")).toMatchObject({ past: ["second visit", "other"] });
  });
});

describe("days are those of Los Angeles", () => {
  it("around midnight", () => {
    const tours = [tour("before", "CONFIRMED", "2026-12-24T23:30"), tour("after", "CONFIRMED", "2026-12-25T00:15")];
    expect(shown(tours, "2026-12-24T23:59")).toMatchObject({ days: [["2026-12-25", "after"]], today: ["before"] });
    // One that began yesterday is still going on.
    expect(shown(tours, "2026-12-25T00:00")).toMatchObject({ days: [], today: ["before", "after"] });
    expect(shown(tours, "2026-12-25T00:30")).toMatchObject({ days: [], past: ["before"], today: ["after"] });
  });

  it("in the nights when the clocks change", () => {
    // In March the Sunday has 23 hours. On winter time the last one would still be on it.
    const spring = ["2027-03-13T23:30", "2027-03-14T00:30", "2027-03-14T10:00", "2027-03-15T00:30"].map((time) => tour(time, "CONFIRMED", time));
    expect(shown(spring, "2027-03-12T09:00").days).toEqual([
      ["2027-03-13", "2027-03-13T23:30"], ["2027-03-14", "2027-03-14T00:30", "2027-03-14T10:00"], ["2027-03-15", "2027-03-15T00:30"],
    ]);
    // In November it has 25. On summer time the last one would be on Monday already.
    const autumn = ["2026-11-01T00:30", "2026-11-01T23:30"].map((time) => tour(time, "CONFIRMED", time));
    expect(shown(autumn, "2026-10-31T09:00").days).toEqual([["2026-11-01", "2026-11-01T00:30", "2026-11-01T23:30"]]);
    expect(shown(autumn, "2026-11-01T09:00")).toMatchObject({ days: [], today: ["2026-11-01T23:30"] });
  });
});

describe("the reader's day", () => {
  const now = new Date(at("2026-12-24T09:00"));

  it("says when two agreed tours are at the same time", () => {
    const [ten, half, eleven] = [tour("ten", "CONFIRMED", "2026-12-25T10:00"), tour("half", "CONFIRMED", "2026-12-25T10:30", {}, { role: "SELLER" }), tour("eleven", "CONFIRMED", "2026-12-25T11:30")];
    expect([ten, half, eleven].map((one) => clashOf(one, [ten, half, eleven], now))).toEqual(["tour with half", "tour of Home of ten", undefined]);
    expect(clashOf(ten, [ten, tour("off", "CANCELLED", "2026-12-25T10:30"), tour("maybe", "PROPOSED", "2026-12-25T10:30")], now)).toBeUndefined();
  });

  it("changes at the moments when something begins, ends or can no longer be chosen", () => {
    expect(momentsOf([tour("ten", "CONFIRMED", "2026-12-25T10:00"), tour("choose", "PROPOSED", ["2026-12-26T10:00", "2026-12-26T12:00"])]))
      .toEqual(["2026-12-25T10:00", "2026-12-25T11:00", "2026-12-26T10:00", "2026-12-26T12:00"].map(at));
  });
});
