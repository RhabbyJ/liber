import { describe, expect, it } from "vitest";
import { matchHome, type HomeToMatch, type MatchLine, type Wishes } from "../../lib/match";
import { betterFit, betterHome } from "./fit";

const lines = (...results: [MatchLine["key"], MatchLine["result"], number?][]): MatchLine[] =>
  results.map(([key, result, nice]) => ({ home: "", key, label: "", result, wish: "", ...(nice === undefined ? {} : { nice }) }));

const house: HomeToMatch = {
  baths: 2, beds: 3, condition: "MOVE_IN_READY", features: ["GARAGE"], inArea: true, lotSize: 6_000, price: 1_150_000, squareFeet: 1_800, type: "HOME", yearBuilt: 1950,
};
const wishes: Wishes = {
  areas: [{ id: "1", name: "Burbank", slug: "burbank" }], bathroomsMin: 2, bedroomsMin: 3, budgetMax: 1_250_000, budgetMin: null, conditions: [], homeTypes: [],
  lotSizeMax: null, lotSizeMin: null, mustHaves: [], niceToHaves: [], squareFeetMax: null, squareFeetMin: 1_500, yearBuiltMin: null,
};

describe("the best fit first", () => {
  it("keeps the order the words suggest: a nice-to-have only decides between equals", () => {
    const every = lines(["beds", "fits"], ["size", "fits"], ["nice", "extra", 0]);
    const withExtra = lines(["beds", "fits"], ["size", "fits"], ["nice", "extra", 1]);
    const oneOpen = lines(["beds", "fits"], ["size", "unknown"], ["nice", "extra", 1]);
    const oneMiss = lines(["beds", "fits"], ["size", "misses"], ["nice", "extra", 1]);
    expect([oneMiss, oneOpen, every, withExtra].sort(betterFit)).toEqual([withExtra, every, oneOpen, oneMiss]);
  });

  it("a budget that is nearly enough comes long before one that is not, whatever else fits", () => {
    const fitOf = (some: Partial<Wishes>, inArea = true) => matchHome({ ...house, inArea }, { ...wishes, ...some });
    const nearly = fitOf({ bedroomsMin: 4, budgetMax: 1_125_000 });
    const never = fitOf({ budgetMax: 450_000 });
    const elsewhere = fitOf({ bedroomsMin: 4 }, false);
    expect([never, elsewhere, nearly].sort(betterFit)).toEqual([nearly, elsewhere, never]);
  });
});

describe("the home a buyer's page starts with", () => {
  const fits = matchHome(house, wishes);
  const roomShort = matchHome({ ...house, beds: 2 }, wishes);
  const silent = matchHome({ ...house, baths: null, beds: null, inArea: null, price: null, squareFeet: null }, wishes);

  it("one that states nothing never stands before one that fits, nor before one that misses a room", () => {
    expect([silent, roomShort, fits].sort(betterHome)).toEqual([fits, roomShort, silent]);
  });

  it("one open question is better than one miss", () => {
    const open = matchHome({ ...house, squareFeet: null }, wishes);
    expect([roomShort, open, fits].sort(betterHome)).toEqual([fits, open, roomShort]);
  });

  it("a piece of land doesn't win because nobody can count its rooms", () => {
    const rich = { ...wishes, bathroomsMin: 8, bedroomsMin: 12, budgetMax: null, budgetMin: 12_500_000, squareFeetMin: 12_000 };
    const land = matchHome({ ...house, baths: null, beds: null, price: 310_000, squareFeet: null, type: "LAND" }, rich);
    const far = matchHome({ ...house, price: 1_420_000 }, rich);
    expect([land, far].sort(betterHome)).toEqual([far, land]);
    // Somebody who asks for no rooms still gets it.
    const lot = { ...wishes, bathroomsMin: null, bedroomsMin: null, budgetMax: 400_000, squareFeetMin: null };
    expect(betterHome(matchHome({ ...house, price: 310_000, type: "LAND" }, lot), matchHome(house, lot))).toBeLessThan(0);
  });
});
