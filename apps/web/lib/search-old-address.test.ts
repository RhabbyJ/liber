import { describe, expect, it } from "vitest";
import { fromOldAddress, isOldAddress } from "./search-old-address";

describe("links from before the search moved to the map", () => {
  it("ask for the same at today's address", () => {
    expect(fromOldAddress({ amenities: ["GARAGE", "POOL"], bathrooms: "2", bedrooms: "3", budgetMax: "1150000", propertySubtype: "HOME", serviceArea: "pasadena" }))
      .toBe("/?features=GARAGE,POOL&baths=2&beds=3&price=1150000&type=HOME&area=pasadena");
    expect(fromOldAddress({ area: "pasadena", market: "los-angeles" })).toBe("/?area=pasadena");
    expect(fromOldAddress({ cursor: "abc", market: "los-angeles" })).toBe("/");
    expect(fromOldAddress({ serviceArea: "x".repeat(5_000) }).length).toBeLessThan(420);
  });

  it("are told apart from those of today", () => {
    expect(isOldAddress({ serviceArea: "pasadena" })).toBe(true);
    expect(isOldAddress({ market: "" })).toBe(true);
    expect(isOldAddress({ area: "pasadena", badges: "pre-approved", beds: "3", condition: "fixer" })).toBe(false);
  });
});
