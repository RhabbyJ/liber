import { describe, expect, it } from "vitest";
import { shownFrom } from "./photo-address";

describe("the address of a photo", () => {
  it("counts from one and knows all of them", () => {
    expect([shownFrom("1", 12), shownFrom("12", 12), shownFrom("all", 12), shownFrom(null, 12)]).toEqual([0, 11, "all", null]);
  });

  it("shows the last one when there are fewer by now", () => {
    expect(shownFrom("40", 12)).toBe(11);
  });

  it("opens nothing for an address that makes no sense, or without photos", () => {
    for (const value of ["", "0", "-1", "1.5", "1e2", "two", "99999"]) expect(shownFrom(value, 12)).toBeNull();
    for (const value of ["1", "all"]) expect(shownFrom(value, 0)).toBeNull();
  });
});
