import { describe, expect, it } from "vitest";
import type { SavedMark } from "../../server/search/saved-searches";
import { withSince } from "./saved-marks";

const at = (minute: number) => `2026-12-24T10:0${minute}:00.000Z`;
const mark = (id: string, minute: number, name = id): SavedMark => ({ alert: "DAILY", at: at(minute), id, key: `beds=${id}`, name });
const names = (marks: SavedMark[]) => marks.map(({ name }) => name);

describe("the saved searches of a page that stays open", () => {
  const known = { asOf: at(5), marks: [mark("1", 1), mark("2", 2)] };

  it("are as they were left here, whatever an older answer of the server says", () => {
    expect(names(withSince(known, new Map()))).toEqual(["1", "2"]);
    expect(names(withSince(known, new Map([["3", mark("3", 6)], ["1", null], ["2", mark("2", 7, "Two")]])))).toEqual(["3", "Two"]);
  });

  it("follow a newer answer: changed with another device, or deleted there", () => {
    expect(names(withSince(known, new Map([["2", mark("2", 1, "Older")], ["3", mark("3", 4, "Deleted since")]])))).toEqual(["1", "2"]);
  });
});
