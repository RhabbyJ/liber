import { readSearch } from "@liber/validators";
import { describe, expect, it } from "vitest";
import { buyersText, fitsHomeText, placeInView, roomsText, searchAsks, searchName, searchTitle, summaryOf, withoutText } from "./search-words";

const search = (text: string) => readSearch(text).query;
const everything = search("price=1150000&beds=3&baths=2.5&type=home&sqft=1840&lot=6000&year=1952&condition=move-in-ready&features=garage,pool&financing=cash,va-loan&within=three-months&badges=pre-approved,id-verified");

it("says whom a seller has not invited, and what taking that away would bring", () => {
  expect(searchAsks(readSearch("price=900000&invited=no").query, {})).toEqual(["Los Angeles County", "$900K", "Not invited yet"]);
  expect(withoutText({ drop: "invited", more: 3 })).toBe("Show 3 buyers you have invited already");
});

describe("a search in words", () => {
  it("names a saved search after what matters most, and never cuts a word", () => {
    expect(searchName(search(""), {})).toBe("Los Angeles County");
    expect(searchName(search("area=pasadena&price=1150000&beds=3"), { area: "Pasadena" })).toBe("Pasadena, $1.15M, 3 bd");
    expect(searchName(search("home=x"), { home: "1200 Oak St" })).toBe("Buyers for 1200 Oak St");
    expect(searchName(search("home=x&map=-118.3,34,-118,34.3"), { home: "1200 Oak St", near: "Pasadena" })).toBe("Buyers for 1200 Oak St, Around Pasadena");
    const long = searchName(everything, { area: "Rancho Palos Verdes" });
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long).toBe("Rancho Palos Verdes, $1.15M, 3 bd, 2.5 ba, House, 1,840 sqft");
    expect(searchName(search("home=x"), { home: "9".repeat(120) }).length).toBe(80);
  });

  it("lists what a saved search asks for, without what its name says already", () => {
    const query = search("area=pasadena&price=1150000&beds=0&within=three-months");
    const asks = searchAsks(query, { area: "Pasadena" });
    expect(asks).toEqual(["Pasadena", "$1.15M", "Studio", "Within 3 months"]);
    expect(summaryOf(asks, "Pasadena, $1.15M, Studio")).toBe("Within 3 months");
    expect(summaryOf(asks, "My first try")).toBe("Pasadena · $1.15M · Studio · Within 3 months");
    expect(searchAsks(search("beds=any&home=x"), { home: "1200 Oak St" })).toEqual(["1200 Oak St"]);
    expect(searchAsks(search("area=x&lot=43560"), { area: "Acton" })).toEqual(["Acton", "1 acre lot"]);
  });

  it("has a heading for every kind of search", () => {
    expect(searchTitle(search(""), {})).toBe("Home buyers in Los Angeles County");
    expect(searchTitle(search("area=x"), { area: { city: null, name: "Burbank", type: "city" } })).toBe("Home buyers in Burbank");
    expect(searchTitle(search("area=x"), { area: { city: null, name: "Burbank", type: "city" }, buying: true })).toBe("Other buyers in Burbank");
    expect(searchTitle(search("area=x"), { area: { city: null, name: "San Fernando Valley", type: "region" } })).toBe("Home buyers in the San Fernando Valley");
    expect(searchTitle(search("area=x"), { area: { city: null, name: "Westside LA", type: "region" } })).toBe("Home buyers in Westside LA");
    expect(searchTitle(search("area=x"), { area: { city: "Echo Park and Silver Lake", name: "90026", type: "zip" } })).toBe("Home buyers in Echo Park 90026");
    expect(searchTitle(search("map=-118.3,34,-118,34.3"), {})).toBe("Home buyers in this map area");
    expect(searchTitle(search("map=-121.6,30.3,-114.9,37.9"), {})).toBe("Home buyers in Los Angeles County");
    expect(searchTitle(search(""), { home: { address: "1200 Oak St", name: "1200 Oak St" } })).toBe("Buyers for 1200 Oak St");
    expect(searchTitle(search(""), { home: { address: null, name: "Condo in Burbank" } })).toBe("Buyers for your condo in Burbank");
  });

  it("calls a piece of the map after the town in its middle", () => {
    const areas = [
      { center: [-118.143, 34.17], name: "91101", type: "zip" }, { center: [-118.14, 34.17], name: "San Gabriel Valley", type: "region" }, { center: [-118.139, 34.16], name: "Pasadena", type: "city" }, { center: [-118.136, 34.19], name: "Altadena", type: "neighborhood" },
    ] as const;
    expect(placeInView(search("map=-118.2,34.1,-118.08,34.24"), areas.map((area) => ({ ...area, center: [...area.center] })))).toBe("Pasadena");
    expect(placeInView(search("map=-118.2,34.17,-118.08,34.24"), areas.map((area) => ({ ...area, center: [...area.center] })))).toBe("Altadena");
    expect(placeInView(search(""), [])).toBeNull();
  });

  it("counts and counts down", () => {
    expect([roomsText(3, 2.5), roomsText(0, null), roomsText(null, 2), roomsText(null, null)]).toEqual(["3 bd, 2.5 ba", "Studio", "2 ba", ""]);
    expect([buyersText(1, true), buyersText(1_204, true), buyersText(42, false)]).toEqual(["1 buyer fits", "1,204 buyers fit", "42 buyers"]);
    const home = { address: "1200 Oak St", name: "1200 Oak St" };
    expect([fitsHomeText({ close: 3, exact: 9 }, home), fitsHomeText({ close: 1, exact: 1 }, { address: null, name: "Condo in Burbank" }), fitsHomeText({ close: 1, exact: 0 }, home), fitsHomeText({ close: 0, exact: 0 }, home)])
      .toEqual(["9 buyers fit 1200 Oak St.", "1 buyer fits your condo in Burbank.", "1 buyer comes close to 1200 Oak St.", ""]);
    expect(withoutText({ drop: "beds", more: 12 })).toBe("Show 12 buyers with any number of beds");
    expect(withoutText({ drop: "price", more: 1, upTo: 650_000 })).toBe("Show 1 buyer who pays up to $650K");
    expect(withoutText({ drop: "price", from: 1_500_000, more: 2 })).toBe("Show 2 buyers who start at $1.5M");
    expect(withoutText({ drop: "price", more: 2 })).toBe("Show 2 buyers at another price");
  });
});
