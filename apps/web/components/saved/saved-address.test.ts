import { describe, expect, it } from "vitest";
import { compareHref, idsIn, listIn, mostIn, savedHref, sortIn } from "./saved-address";

describe("addresses of saved buyers", () => {
  it("carry only what differs from the plain list", () => {
    expect(savedHref({})).toBe("/saved");
    expect(savedHref({ most: 48, sort: "budget" }, ["a", "b"])).toBe("/saved?sort=budget&most=48&compare=a,b");
    expect(savedHref({ home: "oak", sort: "fit" })).toBe("/saved?sort=fit&home=oak");
    expect(compareHref(["a", "b"], { home: "oak", only: true })).toBe("/saved/compare?ids=a,b&home=oak&only=differences");
  });

  it("lead back to the tab one came from", () => {
    expect(savedHref({ list: "viewed" })).toBe("/saved/viewed");
    expect(savedHref({ list: "viewed", most: 48 }, ["a", "b"])).toBe("/saved/viewed?most=48&compare=a,b");
    expect(compareHref(["a", "b"], { list: "viewed" })).toBe("/saved/compare?ids=a,b&from=viewed");
    expect(compareHref(["a", "b"], { home: "oak", sort: "fit" })).toBe("/saved/compare?ids=a,b&home=oak&sort=fit");
    expect([undefined, "viewed", "hidden", "../admin"].map(listIn)).toEqual([undefined, "viewed", undefined, undefined]);
    expect([undefined, "budget", "fit", "saved"].map(sortIn)).toEqual([undefined, "budget", "fit", undefined]);
  });

  it("are read with care: each id once, nothing that cannot be one, at least a page", () => {
    expect(idsIn("b,a,b,,../x,a%20b")).toEqual(["b", "a"]);
    expect(idsIn(null)).toEqual([]);
    expect([undefined, "3", "48", "-1", "1e9", "999999"].map(mostIn)).toEqual([24, 24, 48, 24, 24, 24]);
  });
});
