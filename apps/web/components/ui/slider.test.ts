import { expect, it } from "vitest";
import { handleAt } from "./slider";

it("takes the closest handle, and neither of two in one place before the finger has moved", () => {
  expect(handleAt([20], 3, 2)).toBe(0);
  expect(handleAt([20, 24], 21, 2)).toBe(0);
  expect(handleAt([20, 24], 23, 2)).toBe(1);
  expect(handleAt([20, 20], 21, 2)).toBeNull();
  // Beside them it is clear which of the two can go there.
  expect(handleAt([20, 20], 10, 2)).toBe(0);
  expect(handleAt([20, 20], 30, 2)).toBe(1);
  // Typed the wrong way round.
  expect(handleAt([24, 20], 21, 2)).toBe(1);
});
