import { describe, expect, it } from "vitest";
import { nearestStop, PRICE_STOPS } from "./price-stops";

describe("price stops", () => {
  it("rise from nothing to ten million", () => {
    expect([PRICE_STOPS[0], PRICE_STOPS[1], PRICE_STOPS.at(-1)]).toEqual([0, 50_000, 10_000_000]);
    expect(PRICE_STOPS.every((stop, index) => index === 0 || stop > PRICE_STOPS[index - 1]!)).toBe(true);
    expect(PRICE_STOPS).toEqual(expect.arrayContaining([475_000, 500_000, 1_000_000, 1_200_000, 5_000_000]));
  });
  it("finds the closest one", () => {
    expect([0, 1_149_000, 1_160_000, 99_000_000].map((amount) => PRICE_STOPS[nearestStop(PRICE_STOPS, amount)])).toEqual([0, 1_100_000, 1_200_000, 10_000_000]);
  });
});
