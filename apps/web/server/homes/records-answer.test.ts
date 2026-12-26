import { describe, expect, it } from "vitest";
import { foundNothing, recordOf } from "./records-answer";

const answer = (home: object) => ({ property: [{ identifier: { Id: 184_713_191, attomId: 184_713_191 }, ...home }], status: { code: 0, msg: "SuccessWithResult", total: 1 } });

describe("what public records say", () => {
  it("is read whether the numbers are text and the names have capitals or not", () => {
    expect(recordOf(answer({
      building: { parking: { prkgSpaces: "2" }, rooms: { bathsFull: 2, bathsHalf: 1, bathsTotal: 3, beds: "4" }, size: { livingSize: "2140" }, summary: { levels: 2 } },
      lot: { lotSize1: 0.1653, lotSize2: 7_200 }, summary: { yearBuilt: 1954 },
    }), "HOME")).toEqual({
      facts: { bathrooms: 2.5, bedrooms: 4, lotSize: 7_200, parkingSpaces: 2, squareFeet: 2_140, stories: 2, yearBuilt: 1954 }, id: "184713191",
    });
    expect(recordOf(answer({ building: { rooms: { bathstotal: "2", beds: "4" }, size: { universalsize: 1_600 } }, lot: { lotsize1: "0.25" }, summary: { yearbuilt: "1961" } }), "HOME")?.facts).toEqual({
      bathrooms: 2, bedrooms: 4, lotSize: 10_890, squareFeet: 1_600, yearBuilt: 1961,
    });
  });

  it("is left out where it says nothing: zeros, blanks, impossible numbers", () => {
    expect(recordOf(answer({
      building: { parking: { prkgSpaces: null }, rooms: { bathsTotal: 0, beds: 0 }, size: { livingSize: "" }, summary: { levels: "unknown" } },
      lot: { lotSize1: 0, lotSize2: 0 }, summary: { yearBuilt: 9_999 },
    }), "HOME")?.facts).toEqual({});
    // The form would refuse it, and the seller did not even type it.
    expect(recordOf(answer({ building: { size: { livingSize: 1.85 } } }), "HOME")?.facts).toEqual({});
  });

  it("is only what this type of home has", () => {
    const home = answer({ building: { rooms: { bathsFull: 2, beds: 3 }, size: { livingSize: 1_200 } }, lot: { lotSize2: 90_000 }, summary: { yearBuilt: 1990 } });
    expect(recordOf(home, "CONDO")?.facts).toEqual({ bathrooms: 2, bedrooms: 3, squareFeet: 1_200, yearBuilt: 1990 });
    expect(recordOf(home, "LAND")?.facts).toEqual({ lotSize: 90_000 });
  });

  it("is nothing for an answer without a home", () => {
    for (const body of [null, "<html>", {}, { property: [] }, { property: "none" }, { property: [{ building: {} }] }]) expect(recordOf(body, "HOME")).toBeNull();
    expect(foundNothing({ status: { code: 400, msg: "SuccessWithoutResult", total: 0 } })).toBe(true);
    expect(foundNothing(answer({}))).toBe(false);
  });
});
