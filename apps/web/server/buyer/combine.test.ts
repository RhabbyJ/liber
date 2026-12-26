import type { BuyerInput } from "@liber/validators";
import { expect, it } from "vitest";
import { combine } from "./combine";

const stored: BuyerInput = {
  areas: ["pasadena", "venice"], bathroomsMin: 2, bedroomsMin: 3, bio: "Hello.", budgetMax: 950_000, budgetMin: 700_000, conditions: [], downPayment: 200_000, financing: "CONVENTIONAL",
  homeTypes: ["HOME"], lotSizeMax: null, lotSizeMin: 5_000, mustHaves: ["GARAGE"], niceToHaves: ["POOL"], squareFeetMax: null, squareFeetMin: 1_500, timeline: "ASAP", yearBuiltMin: null,
};
/** What an older page had, and what somebody changed there. */
const from = (had: Partial<BuyerInput>, changed: Partial<BuyerInput>) => combine(stored, { ...had, ...changed }, had);
const oldMoney = { budgetMax: 800_000, budgetMin: null, downPayment: null, financing: null, timeline: null };

it("takes a part as it was sent when nobody knows what the page had", () => {
  expect(combine(stored, oldMoney, null)).toEqual({ ...stored, ...oldMoney });
});

it("changes only what was changed on that page", () => {
  expect(from(oldMoney, {})).toEqual(stored);
  expect(from(oldMoney, { timeline: "FLEXIBLE" })).toEqual({ ...stored, timeline: "FLEXIBLE" });
  expect(from({ bio: null }, { bio: null })).toEqual(stored);
  expect(from({ bio: "Hello." }, { bio: null })).toEqual({ ...stored, bio: null });
});

it("takes the lowest and the highest price as one answer", () => {
  expect(from(oldMoney, { budgetMax: 850_000 })).toEqual({ ...stored, budgetMax: 850_000, budgetMin: null });
  expect(from({ lotSizeMax: null, lotSizeMin: 5_000, squareFeetMax: 2_000, squareFeetMin: null }, { lotSizeMax: 9_000 }))
    .toEqual({ ...stored, lotSizeMax: 9_000, lotSizeMin: 5_000 });
});

it("adds to a list and takes away from it what was added and taken away there", () => {
  expect(from({ areas: ["pasadena"] }, { areas: ["pasadena", "burbank"] }).areas).toEqual(["pasadena", "burbank", "venice"]);
  expect(from({ areas: ["pasadena", "burbank"] }, { areas: ["burbank"] }).areas).toEqual(["venice"]);
  expect(from({ areas: ["pasadena", "venice"] }, { areas: ["venice", "pasadena"] }).areas).toEqual(["venice", "pasadena"]);
  expect(from({ homeTypes: [] }, { homeTypes: ["LAND", "CONDO"] }).homeTypes).toEqual(["HOME", "CONDO", "LAND"]);
});

it("has a feature as a must or as nice to have, never as both", () => {
  const had = { mustHaves: [], niceToHaves: [] };
  expect(from(had, { mustHaves: ["POOL"] })).toEqual({ ...stored, mustHaves: ["GARAGE", "POOL"], niceToHaves: [] });
  expect(from({ mustHaves: ["GARAGE"], niceToHaves: ["POOL"] }, { mustHaves: [], niceToHaves: ["GARAGE", "POOL"] })).toEqual({ ...stored, mustHaves: [], niceToHaves: ["GARAGE", "POOL"] });
});
