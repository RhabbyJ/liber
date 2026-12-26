import { describe, expect, it } from "vitest";
import { keptText, profileChanges } from "./admin-profile";

const said = (values: Record<string, string>) => Object.entries(values).map(([key, value]) => ({ key, label: key.toUpperCase(), value }));

describe("what a buyer changed in a hidden profile", () => {
  it("stands beside what it said before, without what is still the same", () => {
    const before = said({ bio: "Call me at 310-555-0142.", budget: "$900,000 to $1M", down: "$200,000" });
    const now = said({ bio: "We are four.", budget: "$900,000 to $1M", timeline: "Within 3 months" });
    expect(profileChanges(before, now)).toEqual([
      { before: "Call me at 310-555-0142.", key: "bio", label: "BIO", now: "We are four." },
      { before: "$200,000", key: "down", label: "DOWN", now: "" },
      { before: "", key: "timeline", label: "TIMELINE", now: "Within 3 months" },
    ]);
  });

  it("is nothing when everything was changed back, and unknown when nothing was kept", () => {
    expect(profileChanges(said({ budget: "$1M" }), said({ budget: "$1M" }))).toEqual([]);
    expect(profileChanges(null, said({ budget: "$1M" }))).toBeNull();
    expect(profileChanges([null, { key: "budget" }, 7], said({ budget: "$1M" }))).toEqual([{ before: "", key: "budget", label: "BUDGET", now: "$1M" }]);
  });
});

it("finds the buyer's own words among what was kept", () => {
  expect(keptText(said({ bio: "Call me at 310-555-0142.", budget: "$1M" }))).toBe("Call me at 310-555-0142.");
  for (const none of [said({ budget: "$1M" }), [null, { key: "bio" }], null, {}]) expect(keptText(none)).toBeUndefined();
});
