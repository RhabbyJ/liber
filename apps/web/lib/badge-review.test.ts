import { BUYER_DOCUMENTS } from "@liber/validators";
import { expect, it } from "vitest";
import { isCovered, lastDay, longestDay } from "./badge-review";

it("speaks for every price up to the one it is enough for, and for any when nobody said one", () => {
  expect([isCovered(800_000, 800_000), isCovered(800_000, 800_001), isCovered(800_000, 5_000)]).toEqual([true, false, true]);
  expect([isCovered(null, 5_000_000), isCovered(800_000, null), isCovered(null, null)]).toEqual([true, true, true]);
});

it("lets a paper count until the day it says, and never longer than its kind can", () => {
  const [letter, , photoId] = BUYER_DOCUMENTS;
  const longest = longestDay("2026-12-24", letter);
  expect([longest, longestDay("2027-12-24", photoId)]).toEqual(["2027-03-24", "2028-12-23"]); // 2028 has one day more
  expect(lastDay(longest, "2027-01-31")).toBe("2027-01-31");
  // A letter with a later day on it, one without any, and a field nobody has filled in.
  for (const written of ["2027-06-30", undefined, null, ""]) expect(lastDay(longest, written)).toBe(longest);
});
