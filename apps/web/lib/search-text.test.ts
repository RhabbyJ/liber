import { describe, expect, it } from "vitest";
import { matchHome, type HomeToMatch, type Wishes } from "./match";
import { fitText } from "./search-text";

const wishes: Wishes = {
  areas: [{ id: "1", name: "Pasadena", slug: "pasadena" }, { id: "2", name: "Glendale", slug: "glendale" }], bathroomsMin: 2, bedroomsMin: 3, budgetMax: 1_250_000, budgetMin: null, conditions: [],
  homeTypes: ["HOME", "TOWNHOUSE"], lotSizeMax: null, lotSizeMin: null, mustHaves: ["GARAGE", "POOL"], niceToHaves: ["YARD"], squareFeetMax: null, squareFeetMin: 1_500, yearBuiltMin: null,
};
const home: HomeToMatch = {
  baths: 2, beds: 3, condition: "MOVE_IN_READY", features: ["GARAGE", "POOL"], inArea: true, lotSize: null, price: 1_200_000, squareFeet: 1_600, type: "HOME", yearBuilt: null,
};
const text = (facts: Partial<HomeToMatch>, wanted: Partial<Wishes> = {}) => fitText(matchHome({ ...home, ...facts }, { ...wishes, ...wanted }));

describe("the line on a card about the fit", () => {
  it("says that everything fits, or which facts the home does not state", () => {
    expect(text({})).toEqual({ fits: true, text: "Fits every wish" });
    expect(text({ price: null })).toEqual({ fits: true, text: "Fits · Price not stated" });
    expect(text({ features: [], price: null })).toEqual({ fits: true, text: "Fits · 2 facts not stated" });
  });

  it.each<[Partial<HomeToMatch>, string]>([
    [{ inArea: false }, "Your home is in another place"],
    [{ inArea: false, nearArea: true }, "Just outside their area"],
    [{ price: 1_300_000 }, "$50,000 over their budget"],
    [{ type: "CONDO" }, "Wants house or townhouse"],
    [{ beds: 2 }, "1 bed too few"],
    [{ baths: 1.5 }, "Half a bath too few"],
    [{ squareFeet: 900 }, "600 sqft too small"],
    [{ features: ["YARD"] }, "Wants garage and pool"],
  ])("names the one thing that is missed, and by how much: %o", (facts, says) => {
    expect(text(facts)).toEqual({ fits: false, text: says });
  });

  it("calls it no fault when the home costs less than they would spend", () => {
    expect(text({ price: 900_000 }, { budgetMin: 1_000_000 })).toEqual({ fits: false, mild: true, text: "$100,000 under their budget" });
  });

  it("says what the buyer wants where there is no number", () => {
    expect(text({ yearBuilt: 1952 }, { yearBuiltMin: 1990 })).toEqual({ fits: false, text: "Wants 1990 or newer" });
  });

  it("only counts when more is missed", () => {
    expect(text({ beds: 1, price: 2_000_000 })).toEqual({ fits: false, text: "Fits 5 of 7 wishes" });
  });

  it("stays silent when there is nothing to compare", () => {
    expect(fitText([])).toBeNull();
    expect(fitText(matchHome({ ...home, baths: null, beds: null, features: [], inArea: null, price: null, squareFeet: null, type: null }, wishes))).toBeNull();
  });
});
