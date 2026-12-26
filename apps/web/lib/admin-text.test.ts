import { describe, expect, it } from "vitest";
import { dealsText, hideText, holdText, knownText, resumeText, shownText, some, suspendText, waited, weekEnd, weekName } from "./admin-text";

const now = new Date("2026-12-24T20:00:00Z");
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

describe("how long something waits", () => {
  it.each([
    [0, "1 min"], [59, "59 min"], [60, "1 hour"], [47 * 60, "47 hours"], [48 * 60, "2 days"], [71 * 60, "2 days"], [40 * 24 * 60, "40 days"],
  ])("%i minutes", (minutes, words) => expect(waited(ago(minutes), now)).toBe(words));

  it("is never less than nothing when the clocks differ", () => expect(waited(ago(-3), now)).toBe("1 min"));
});

it("says what becomes of what somebody has begun, and nothing when that is nothing", () => {
  const [none, one, both] = [{ chats: 0, invites: 0 }, { chats: 1, invites: 0 }, { chats: 2, invites: 1 }];
  expect([none, one, both].map(dealsText)).toEqual(["", "1 chat", "2 chats and 1 invite"]);
  const shut = "Maya is logged out everywhere and can't log in.";
  expect([none, one, both].map((count) => suspendText("Maya", count))).toEqual([shut, `${shut} 1 chat ends for good.`, `${shut} 2 chats and 1 invite end for good.`]);
  expect([none, one, both].map(holdText)).toEqual(["", " 1 chat is on hold until then.", " 2 chats and 1 invite are on hold until then."]);
  expect(hideText("Maya", one)).toBe("Sellers no longer see Maya. Once Maya has changed the profile it comes back to you. 1 chat is on hold until then.");
  expect([none, one, both].map(resumeText)).toEqual(["", " 1 chat goes on.", " 2 chats and 1 invite go on."]);
});

it("does not promise that sellers find somebody who has paused the profile", () => {
  const some = { chats: 2, invites: 0 };
  expect(shownText("Maya", "ACTIVE", some)).toBe("Showing it again lets sellers find Maya. 2 chats go on.");
  expect(shownText("Maya", "PAUSED", some)).toBe("Shown again, it is still paused. 2 chats go on.");
  expect(shownText("Maya", "DRAFT", { chats: 0, invites: 0 })).toBe("Shown again, it is still not published.");
});

it("says what is known about somebody, and nothing about most people", () => {
  expect(knownText({ open: 0, reports: 0, suspendedBefore: false })).toBe("");
  expect(knownText({ open: 0, reports: 1, suspendedBefore: false })).toBe("1 report");
  expect(knownText({ open: 1, reports: 1, suspendedBefore: false })).toBe("1 report, not decided");
  expect(knownText({ open: 1, reports: 2, suspendedBefore: true })).toBe("Suspended before, 2 reports, 1 not decided");
});

it("names a few and counts the rest, but never only one", () => {
  const all = ["Robin", "Alex", "Jo", "Max", "Kim"];
  expect([1, 2, 4, 5].map((count) => some(all.slice(0, count)))).toEqual(["Robin", "Robin and Alex", "Robin, Alex, Jo and Max", "Robin, Alex, Jo and 2 others"]);
});

it("names a week by its days in Los Angeles", () => {
  expect(weekName({ from: "2026-12-17T20:00:00Z", to: "2026-12-24T20:00:00Z" })).toBe("Dec 17 to 24");
  expect(weekName({ from: "2026-11-26T20:00:00Z", to: "2026-12-03T20:00:00Z" })).toBe("Nov 26 to Dec 3");
  // Six in the morning in London is still the evening before in Los Angeles.
  expect(weekName({ from: "2026-12-01T06:00:00Z", to: "2026-12-08T06:00:00Z" })).toBe("Nov 30 to Dec 7");
  expect(weekEnd({ to: "2026-12-08T06:00:00Z" })).toBe("Dec 7");
});
