import { describe, expect, it } from "vitest";
import { askedFrom, listHref, MOST_STEPS } from "./invite-list";

describe("the address of a list of invites", () => {
  it("says the same again when it is read", () => {
    for (const asked of [{ homeId: "h1", show: "past", steps: 3 }, { homeId: undefined, show: "open", steps: 1 }, { homeId: undefined, show: undefined, steps: 1 }] as const) {
      expect(askedFrom(Object.fromEntries(new URL(listHref("/seller/invites", asked), "http://liber.test").searchParams))).toEqual(asked);
    }
    expect(listHref("/buyer/invites", {})).toBe("/buyer/invites");
    expect(listHref("/seller/invites", { homeId: "h1", show: "waiting", steps: 1 })).toBe("/seller/invites?home=h1&show=waiting");
  });

  it("takes nonsense as nothing, and has an end", () => {
    expect(askedFrom({ home: ["a", "b"], show: "all", steps: "x" })).toEqual({ homeId: undefined, show: undefined, steps: 1 });
    expect([askedFrom({ steps: "-3" }).steps, askedFrom({ steps: ["2", "3"] }).steps, askedFrom({ steps: "9999" }).steps]).toEqual([1, 1, MOST_STEPS]);
  });
});
