import { expect, it } from "vitest";
import { createSteps } from "./steps";

it("makes everything that is tried in an open filter one step, and moving the map none", () => {
  const steps = createSteps();
  expect([steps.replaces(false), steps.replaces(true), steps.replaces(false)]).toEqual([false, true, false]);
  steps.edit(true);
  // The map settles while the filter is open: the first price is still a step of its own.
  expect([steps.replaces(true), steps.replaces(false), steps.replaces(false), steps.replaces(true)]).toEqual([true, false, true, true]);
  steps.edit(false);
  expect(steps.replaces(false)).toBe(false);
});

it("never writes over the step somebody has just gone back to", () => {
  const steps = createSteps();
  steps.edit(true);
  steps.replaces(false);
  steps.back();
  expect([steps.replaces(false), steps.replaces(false)]).toEqual([false, true]);
  steps.edit(false);
  steps.back();
  expect(steps.replaces(false)).toBe(false);
});
