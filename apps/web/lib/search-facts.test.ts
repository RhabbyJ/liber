import { EMPTY_SEARCH, readSearch, writeSearch, type SearchQuery } from "@liber/validators";
import { describe, expect, it } from "vitest";
import { factsOf, given, leaving, leftOut, saysSomething, sortOf, visibleTo, withChange, type Said, type SearchFacts } from "./search-facts";
import { NO_FILTERS } from "./search-words";

const home: SearchFacts = { baths: 2.5, beds: 3, condition: null, features: ["GARAGE", "POOL"], lotSize: null, price: 1_150_000, squareFeet: 1_840, type: "HOME", yearBuilt: 1952 };
const search = (patch: Partial<SearchQuery> = {}): SearchQuery => ({ ...EMPTY_SEARCH, ...patch });

describe("what a search knows about the home", () => {
  it("is the chosen home, unless something else was said, or that it does not matter", () => {
    expect(factsOf(search(), home)).toEqual(home);
    expect(factsOf(search({ beds: 5, features: "any", lot: 6_000, price: "any" }), home)).toEqual({ ...home, beds: 5, features: [], lotSize: 6_000, price: null });
    expect(factsOf(search({ beds: 5 }))).toMatchObject({ beds: 5, price: null, type: null });
  });

  it.each<[string, Said]>([
    ["another price", { price: 900_000 }],
    ["the home's own price", { price: 1_150_000 }],
    ["nothing about the price", { price: null }],
    ["a studio", { beds: 0 }],
    ["something the home does not tell", { condition: "FIXER", lot: 5_000 }],
    ["nothing about what it does not tell", { condition: null, lot: null }],
    ["other features", { features: ["GARAGE"] }],
    ["the home's own features", { features: ["GARAGE", "POOL"] }],
    ["no features", { features: [] }],
  ])("holds exactly what was said: %s", (_, said) => {
    const wanted = { ...home, ...Object.fromEntries(Object.entries(said).map(([key, value]) => [{ lot: "lotSize" }[key] ?? key, value])) };
    expect(factsOf(search(given(said, home)), home)).toEqual(wanted);
  });

  it("leaves the address alone where nothing differs from the home", () => {
    expect(given({ beds: 3, features: ["GARAGE", "POOL"], lot: null, price: 1_150_000 }, home)).toEqual({ beds: null, features: null, lot: null, price: null });
    expect(given({ beds: null, price: 1 }, home)).toEqual({ beds: "any", price: 1 });
    expect(given({ beds: null, features: [] })).toEqual({ beds: null, features: null });
  });

  it("names what should not be asked for, as the comparison calls it", () => {
    expect(leftOut(search())).toEqual([]);
    expect(leftOut(search({ beds: "any", features: "any", price: "any", size: 1_500 })).sort()).toEqual(["beds", "budget", "must", "nice"]);
  });

  it("decides whether there is a best match", () => {
    expect(saysSomething(factsOf(search()))).toBe(false);
    expect(saysSomething(factsOf(search({ beds: 0 })))).toBe(true);
    expect(saysSomething(factsOf(search({ features: ["POOL"] })))).toBe(true);
    expect([sortOf(null, true), sortOf(null, false), sortOf("best", false), sortOf("new", true)]).toEqual(["best", "active", "active", "new"]);
  });
});

describe("a filter that the type of home has no use for", () => {
  /** What the address says after each change, one after the other. */
  function after(...patches: Partial<SearchQuery>[]) {
    let [aside, now]: [Partial<SearchQuery>, SearchQuery] = [{}, search()];
    return patches.map((patch) => {
      const next = withChange(now, patch, aside);
      [aside, now] = [next.aside, readSearch(writeSearch(next.query)).query];
      return writeSearch(now);
    });
  }

  it("waits while land is chosen, and comes back when it goes", () => {
    expect(after({ beds: 3, size: 1_500 }, { type: "LAND" }, { lot: 7_000 }, { type: "CONDO" }, { price: 900_000 }, { type: null }))
      .toEqual(["beds=3&sqft=1500", "type=land", "type=land&lot=7000", "beds=3&type=condo&sqft=1500", "price=900000&beds=3&type=condo&sqft=1500", "price=900000&beds=3&sqft=1500&lot=7000"]);
  });

  it("does not come back once it was cleared or said anew", () => {
    expect(after({ beds: 3 }, { type: "LAND" }, NO_FILTERS, { type: "HOME" }).at(-1)).toBe("type=home");
    expect(after({ beds: 3, size: 1_500 }, { type: "LAND" }, { size: null, type: null }).at(-1)).toBe("beds=3");
  });

  it("does not come back after Back either, where the address says everything", () => {
    const { aside } = withChange(search({ beds: 3 }), { type: "LAND" }, {});
    expect(withChange(search(), { price: 900_000 }, aside)).toEqual({ aside: {}, query: search({ price: 900_000 }) });
  });

  it("stays out when somebody follows the advice to leave the type out, because it did not count in that number", () => {
    const land = search({ price: 900_000, type: "LAND" });
    expect(withChange(land, leaving("type", factsOf(land)), { beds: 3 }).query).toEqual(search({ price: 900_000 }));
    expect(factsOf(withChange(search({ home: "x", type: "LAND" }), leaving("type", factsOf(search({ type: "LAND" }), home), home), {}).query, home))
      .toEqual({ ...home, baths: null, beds: null, features: [], squareFeet: null, type: null, yearBuilt: null });
    expect([leaving("beds", factsOf(search({ beds: 3 }))), leaving("badges", factsOf(land)), leaving("map", factsOf(land))]).toEqual([{ beds: null }, { badges: [] }, { map: null }]);
  });
});

describe("a search as somebody can see it", () => {
  const asked = search({ beds: 3, financing: ["CASH"], home: "x", price: 900_000, within: "ASAP" });

  it("keeps from previews what they do not show", () => {
    expect(visibleTo(true, asked)).toEqual(asked);
    expect(visibleTo(false, asked)).toEqual(search({ beds: 3, price: 900_000 }));
    // Their own home they may compare with.
    expect(visibleTo(false, { ...asked, home: "h1" }, home)).toEqual(search({ beds: 3, home: "h1", price: 900_000 }));
  });

  it("asks a piece of land for nothing it does not have, also when it is the chosen home", () => {
    const land: SearchFacts = { ...home, baths: null, beds: null, features: [], lotSize: 6_000, type: "LAND", yearBuilt: null };
    expect(visibleTo(true, asked, land)).toEqual({ ...asked, beds: null });
    expect(visibleTo(true, { ...asked, type: "HOME" }, land)).toEqual({ ...asked, type: "HOME" });
  });
});
