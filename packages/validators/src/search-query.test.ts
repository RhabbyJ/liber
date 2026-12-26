import { describe, expect, it } from "vitest";
import { EMPTY_SEARCH, readSearch, searchKey, writeSearch, type SearchQuery } from "./search-query";

const full: SearchQuery = {
  area: "la-canada-flintridge", badges: ["PRE_APPROVED"], baths: 2.5, beds: 0, condition: "MOVE_IN_READY", features: ["GARAGE", "POOL"], financing: ["CASH", "CONVENTIONAL"], home: "aB3_-x", invited: "no",
  lot: 6_000, map: [-118.31, 34, -118.052, 34.3], page: 3, price: 1_150_000, size: "any", sort: "new", type: "TOWNHOUSE", within: "THREE_MONTHS", year: 1952,
};

describe("the address of a search", () => {
  it("holds everything, in one way of writing", () => {
    const text = writeSearch(full);
    expect(text).toBe("area=la-canada-flintridge&home=aB3_-x&price=1150000&beds=0&baths=2.5&type=townhouse&sqft=any&lot=6000&year=1952&condition=move-in-ready"
      + "&features=garage,pool&financing=cash,conventional&within=three-months&badges=pre-approved&invited=no&sort=new&map=-118.31,34,-118.052,34.3&page=3");
    expect(readSearch(text)).toEqual({ query: full, unread: [] });
    expect(readSearch(text.split("&").reverse().join("&")).query).toEqual(full);
    expect(writeSearch(EMPTY_SEARCH)).toBe("");
  });

  it("is read the way people and programs damage it", () => {
    expect(readSearch("features=pool,GARAGE,pool&type=Townhouse&condition=MOVE_IN_READY").query).toMatchObject({ condition: "MOVE_IN_READY", features: ["GARAGE", "POOL"], type: "TOWNHOUSE" });
    expect(readSearch({ area: ["pasadena", "glendale"], beds: "", utm_source: "mail" })).toEqual({ query: { ...EMPTY_SEARCH, area: "pasadena" }, unread: [] });
  });

  it.each([
    "area=../admin", "area=Pasadena%20CA", "home=a b", "price=-1", "price=1e9", "price=12345678901", "beds=2.5", "baths=2.3", "beds=x", "type=castle", "features=pool,moat", "within=flexible", "badges=vip", "invited=yes",
    "sort=price", "page=0", "map=1,2,3", "map=-118,34,-119,35", "map=a,b,c,d", "map=-118.3,34,-118,99", `features=${"pool,".repeat(200)}`,
  ])("leaves out and names what makes no sense: %s", (text) => {
    expect(readSearch(text)).toEqual({ query: EMPTY_SEARCH, unread: [text.split("=")[0]] });
  });

  it("has one way to look everywhere: no place at all", () => {
    expect(readSearch("area=los-angeles-county&beds=3")).toEqual({ query: { ...EMPTY_SEARCH, beds: 3 }, unread: [] });
    expect(readSearch("area=los-angeles").query.area).toBe("los-angeles");
  });

  it("does not ask land for its rooms, or a condo for its lot", () => {
    const rooms = "beds=3&baths=2&sqft=1500&year=1990&condition=fixer&features=pool";
    expect(readSearch(`${rooms}&lot=5000&type=land`)).toEqual({ query: { ...EMPTY_SEARCH, lot: 5_000, type: "LAND" }, unread: [] });
    expect(readSearch("lot=5000&type=condo&beds=3").query).toEqual({ ...EMPTY_SEARCH, beds: 3, type: "CONDO" });
    expect(writeSearch({ beds: 3, features: ["POOL"], lot: 5_000, price: 900_000, type: "LAND" })).toBe("price=900000&type=land&lot=5000");
    // Whatever type the chosen home is, somebody asked not to compare it.
    expect(writeSearch(readSearch(`home=x&${rooms}&lot=5000&type=any`).query)).toBe("home=x&beds=3&baths=2&type=any&sqft=1500&lot=5000&year=1990&condition=fixer&features=pool");
  });

  it("only leaves something out of the comparison where a home says it", () => {
    expect(readSearch("home=x&price=any&beds=3").query).toEqual({ ...EMPTY_SEARCH, beds: 3, home: "x", price: "any" });
    expect(readSearch("price=any&beds=3&features=any")).toEqual({ query: { ...EMPTY_SEARCH, beds: 3 }, unread: [] });
  });

  it("holds every piece of the map one can look at, also the few meters of a low map at the closest zoom", () => {
    for (let step = 0; step < 100; step += 1) {
      const [west, south] = [-118.15 + step / 7_000, 34.14 + step / 9_000];
      const { query: { map }, unread } = readSearch(writeSearch({ map: [west, south, west + 0.000_9, south + 0.000_4] }));
      expect([unread, map !== null && map[0] < map[2] && map[1] < map[3]]).toEqual([[], true]);
    }
  });

  it("makes the same search the same, whatever its order and page", () => {
    expect(searchKey(full)).toBe(searchKey({ ...full, page: 1, sort: "changed" }));
    expect(readSearch("sort=changed").query.sort).toBe("changed");
    expect(searchKey(full)).not.toBe(searchKey({ ...full, beds: 1 }));
    expect(searchKey({ ...EMPTY_SEARCH, map: [-118.300_4, 34.000_1, -118.052_3, 34.299_9] })).toBe("map=-118.3,34,-118.052,34.3");
  });
});
