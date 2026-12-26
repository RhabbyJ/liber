import { describe, expect, it } from "vitest";
import { fitCount, howFarOff, matchHome, missText, worstFirst, type HomeToMatch, type Wishes } from "./match";

const anything: Wishes = {
  areas: [], bathroomsMin: null, bedroomsMin: null, budgetMax: null, budgetMin: null, conditions: [], homeTypes: [], lotSizeMax: null, lotSizeMin: null,
  mustHaves: [], niceToHaves: [], squareFeetMax: null, squareFeetMin: null, yearBuiltMin: null,
};
const home: HomeToMatch = {
  baths: 2, beds: 3, condition: "MOVE_IN_READY", features: ["GARAGE", "YARD"], inArea: true, lotSize: 6_000, price: 1_100_000, squareFeet: 1_600, type: "HOME", yearBuilt: 1952,
};
const results = (wishes: Partial<Wishes>, facts: Partial<HomeToMatch> = {}) =>
  Object.fromEntries(matchHome({ ...home, ...facts }, { ...anything, ...wishes }).map(({ key, result }) => [key, result]));

describe("a home and a buyer's wishes", () => {
  it("compares only what the buyer asked for", () => {
    expect(matchHome(home, anything)).toEqual([]);
    expect(results({ areas: [{ id: "1", name: "Pasadena", slug: "pasadena" }], bedroomsMin: 3, budgetMax: 1_200_000, homeTypes: ["HOME", "CONDO"] }))
      .toEqual({ area: "fits", beds: "fits", budget: "fits", type: "fits" });
  });

  it("finds each miss", () => {
    const lines = matchHome({ ...home, inArea: false }, {
      ...anything, areas: [{ id: "1", name: "Glendale", slug: "glendale" }], bathroomsMin: 2.5, bedroomsMin: 4, budgetMax: 1_000_000, conditions: ["FIXER"], homeTypes: ["CONDO"],
      lotSizeMin: 7_000, mustHaves: ["GARAGE", "POOL"], squareFeetMax: 1_500, yearBuiltMin: 1990,
    });
    expect(lines.filter(({ result }) => result === "misses")).toHaveLength(10);
    expect(lines.find(({ key }) => key === "must")).toMatchObject({ home: "No pool", lacks: "Pool", wish: "Garage and pool" });
    expect(results({ budgetMin: 1_200_000 })).toEqual({ budget: "misses" });
  });

  it("writes sizes as the buyer's page does", () => {
    const [size, lot] = matchHome({ ...home, lotSize: 21_780 }, { ...anything, lotSizeMax: 43_560, lotSizeMin: 5_000, squareFeetMin: 1_500 });
    expect([size!.wish, size!.home, lot!.wish, lot!.home]).toEqual(["1,500 sqft or more", "1,600 sqft", "5,000 sqft to 1 acre", "0.5 acres"]);
  });

  it("holds nothing against a home that has not said", () => {
    const wishes = { bathroomsMin: 2, bedroomsMin: 3, budgetMax: 1, conditions: ["FIXER" as const], homeTypes: ["CONDO" as const], mustHaves: ["POOL" as const], squareFeetMin: 1, yearBuiltMin: 1990 };
    const silent = matchHome({ baths: null, beds: null, condition: null, features: [], inArea: null, lotSize: null, price: null, squareFeet: null, type: null, yearBuilt: null }, { ...anything, ...wishes });
    expect(silent).toHaveLength(8);
    expect(new Set(silent.map(({ result }) => result))).toEqual(new Set(["unknown"]));
  });

  it("asks no kind of home for what it can't have: no rooms and no features of land, no lot of a condo", () => {
    const wishes = {
      bathroomsMin: 2, bedroomsMin: 4, budgetMax: 1_200_000, conditions: ["FIXER" as const], homeTypes: ["HOME" as const, "CONDO" as const, "LAND" as const],
      lotSizeMin: 9_000, mustHaves: ["POOL" as const], niceToHaves: ["VIEW" as const], squareFeetMin: 2_000, yearBuiltMin: 1990,
    };
    expect(Object.keys(results(wishes))).toEqual(["budget", "type", "beds", "baths", "size", "lot", "year", "condition", "must", "nice"]);
    expect(results(wishes, { baths: null, beds: null, condition: null, features: [], squareFeet: null, type: "LAND", yearBuilt: null })).toEqual({ budget: "fits", lot: "misses", type: "fits" });
    expect(results(wishes, { lotSize: null, type: "CONDO" })).not.toHaveProperty("lot");
  });

  it("names what is missing so that nobody takes it for something the home has", () => {
    const must = (mustHaves: Wishes["mustHaves"]) => matchHome(home, { ...anything, mustHaves })[0]!;
    expect(must(["POOL", "VIEW", "GARAGE"])).toMatchObject({ home: "No pool or view", lacks: "Pool and view", result: "misses" });
    expect([must(["GARAGE", "YARD"]).home, must(["GARAGE"]).home]).toEqual(["Has it all", "Has it"]);
    expect([must(["SINGLE_STORY"]).home, must(["SINGLE_STORY", "POOL"]).home]).toEqual(["More than one story", "No pool and more than one story"]);
  });

  it("says what a home has of the nice-to-haves, and never counts them", () => {
    const nice = (niceToHaves: Wishes["niceToHaves"], facts: Partial<HomeToMatch> = {}) => matchHome({ ...home, ...facts }, { ...anything, niceToHaves })[0]!;
    expect([nice(["YARD", "POOL"]), nice(["GARAGE", "YARD"]), nice(["YARD"]), nice(["POOL", "VIEW"]), nice(["POOL"])].map(({ home: has, nice: some }) => [has, some]))
      .toEqual([["Has yard", 1], ["Has it all", 2], ["Has it", 1], ["None of them", 0], ["No pool", 0]]);
    expect(nice(["POOL"], { features: [] }).home).toBe("");
    expect(nice(["POOL", "SINGLE_STORY"], { features: ["SINGLE_STORY"] }).home).toBe("Single story");
    expect(results({ niceToHaves: ["YARD", "POOL"] })).toEqual({ nice: "extra" });
  });

  it("measures every home against the same number of wishes", () => {
    const wishes = { ...anything, bedroomsMin: 3, budgetMax: 1_000_000, niceToHaves: ["YARD" as const], yearBuiltMin: 1950 };
    expect(fitCount(matchHome(home, wishes))).toEqual({ fits: 2, unknown: 0, wishes: 3 });
    expect(fitCount(matchHome({ ...home, features: [], yearBuilt: null }, wishes))).toEqual({ fits: 1, unknown: 1, wishes: 3 });
  });
});

describe("how far off a home is", () => {
  const words = (wishes: Partial<Wishes>, facts: Partial<HomeToMatch> = {}) => matchHome({ ...home, ...facts }, { ...anything, ...wishes }).map((line) => missText(line));

  it("is said in numbers, measured from the end of the wish that it misses", () => {
    expect(words({ budgetMax: 1_075_000, budgetMin: 900_000 })).toEqual(["$25,000 over their budget"]);
    expect(words({ budgetMax: 1_300_000, budgetMin: 1_140_000 })).toEqual(["$40,000 under their budget"]);
    expect(missText(matchHome(home, { ...anything, budgetMax: 1_075_000 })[0]!, "BUYER")).toBe("$25,000 over your budget");
    expect(words({ bathroomsMin: 2.5, bedroomsMin: 5 })).toEqual(["2 beds too few", "Half a bath too few"]);
    expect(words({ lotSizeMin: 7_200, squareFeetMin: 1_900 })).toEqual(["300 sqft too small", "Lot 1,200 sqft too small"]);
    expect(words({ lotSizeMax: 5_000, squareFeetMax: 1_500 })).toEqual(["100 sqft too large", "Lot 1,000 sqft too large"]);
  });

  it("is left out where nothing is missed, nothing is stated, or no number says it", () => {
    expect(words({ bedroomsMin: 3, budgetMax: 1_100_000 })).toEqual([null, null]);
    expect(words({ budgetMax: 1 }, { price: null })).toEqual([null]);
    expect(words({ homeTypes: ["CONDO"], mustHaves: ["POOL"], yearBuiltMin: 1990 })).toEqual([null, null, null]);
  });

  it("weighs the price by how far off it is, a place elsewhere more than a room, and nothing that is only nice to have", () => {
    const far = (wishes: Partial<Wishes>, facts: Partial<HomeToMatch> = {}) => howFarOff(matchHome({ ...home, ...facts }, { ...anything, ...wishes }));
    expect(far({ bedroomsMin: 3, budgetMax: 1_100_000, niceToHaves: ["POOL"] })).toBe(0);
    expect(far({ budgetMax: 1_000_000 })).toBeCloseTo(2);
    expect(far({ budgetMax: 10_000 })).toBe(11);
    expect(far({ areas: [{ id: "1", name: "Glendale", slug: "glendale" }] }, { inArea: false })).toBe(3);
    expect(far({ bedroomsMin: 4, yearBuiltMin: 1990 })).toBe(2);
    expect(far({ bedroomsMin: 4, budgetMax: 1 }, { beds: null, price: null })).toBe(0);
  });

  it("puts what misses first and the nice-to-haves last", () => {
    const lines = matchHome({ ...home, squareFeet: null }, { ...anything, bedroomsMin: 3, niceToHaves: ["YARD"], squareFeetMin: 1_000, yearBuiltMin: 1990 });
    expect(worstFirst(lines).map(({ key }) => key)).toEqual(["year", "size", "beds", "nice"]);
  });
});
