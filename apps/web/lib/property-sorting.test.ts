import { describe, expect, it } from "vitest";
import { moved, nearestCell, placeOf, stepFrom } from "./property-sorting";

const list = ["a", "b", "c", "d", "e"];

describe("sorting photos", () => {
  it("shows the same places while one is held as after it is let go", () => {
    for (let from = 0; from < 5; from += 1) {
      for (let to = 0; to < 5; to += 1) {
        const shown: string[] = [];
        for (const [index, name] of list.entries()) shown[placeOf(index, from, to)] = name;
        expect(shown).toEqual(moved(list, from, to));
      }
    }
  });

  it("finds the place under the pointer, also between and beside them", () => {
    const cells = [0, 1, 2, 3].map((index) => ({ height: 90, width: 120, x: (index % 2) * 130, y: Math.floor(index / 2) * 100 }));
    expect([[60, 45], [180, 30], [70, 140], [900, 900], [-50, -50]].map(([x, y]) => nearestCell(cells, x!, y!))).toEqual([0, 1, 2, 3, 0]);
  });

  it("moves with the keys and stops at both ends", () => {
    expect([stepFrom(0, "ArrowLeft", 8), stepFrom(0, "ArrowRight", 8), stepFrom(7, "ArrowDown", 8), stepFrom(4, "Home", 8), stepFrom(4, "End", 8), stepFrom(4, "a", 8)]).toEqual([0, 1, 7, 0, 7, 4]);
  });
});
