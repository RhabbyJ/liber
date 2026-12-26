import { describe, expect, it } from "vitest";
import { PRICE_STOPS } from "./price-stops";
import { buyersByPrice, fitsAt, mostFits, type FitSteps } from "./search-curve";

/** Three buyers: up to $700,000, from $650,000 to $812,500, and from $805,000 to $840,000. */
const steps: FitSteps = [[0, 1], [650_000, 2], [700_001, 1], [805_000, 2], [812_501, 1], [840_001, 0]];

describe("how many buyers fit at a price", () => {
  it("counts both ends of a budget, and one dollar beside them no more", () => {
    const around = [1, 649_999, 650_000, 700_000, 700_001, 804_999, 805_000, 812_500, 812_501, 840_000, 840_001, 100_000_000];
    expect(around.map((price) => fitsAt(steps, price))).toEqual([1, 1, 2, 2, 1, 1, 2, 2, 1, 1, 0, 0]);
    expect(fitsAt([], 700_000)).toBe(0);
    expect(fitsAt([[650_000, 2]], 600_000)).toBe(0);
  });

  it("is highest at the top of the last price that nobody beats, also between two bars", () => {
    expect(mostFits(steps)).toEqual({ buyers: 2, price: 812_500 });
    expect(PRICE_STOPS).not.toContain(812_500);
    // One leaves and another comes at the next dollar: still as many.
    expect(mostFits([[500_000, 3], [600_000, 3], [650_001, 1], [700_001, 0]])).toEqual({ buyers: 3, price: 650_000 });
    expect(mostFits([[500_000, 3]])).toEqual({ buyers: 3, price: 500_000 });
    expect(mostFits([])).toBeNull();
  });
});

describe("the bars over the map's price filter", () => {
  it("add up the spans, and leave out a budget that lies between two stops", () => {
    const [low, high] = [PRICE_STOPS.indexOf(500_000), PRICE_STOPS.indexOf(600_000)];
    const buyers = buyersByPrice([[0, high, 4], [low, null, 2], [low + 1, low, 9]]);
    expect([buyers[0], buyers[low - 1], buyers[low], buyers[high], buyers[high + 1], buyers.at(-1)]).toEqual([4, 4, 6, 6, 2, 2]);
  });
});
