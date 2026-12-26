import { describe, expect, it } from "vitest";
import { isPulledAway } from "./use-sheet";

describe("a sheet that is pulled down", () => {
  it("goes away after a quarter of its height or a flick, and comes back after a slip of the finger", () => {
    const pull = (pulled: number, ms: number) => isPulledAway({ height: 360, ms, pulled });
    expect([pull(100, 900), pull(60, 90)]).toEqual([true, true]);
    expect([pull(80, 900), pull(12, 10), pull(0, 0)]).toEqual([false, false, false]);
  });
});
