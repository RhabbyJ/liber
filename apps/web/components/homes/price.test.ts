import { expect, it, vi } from "vitest";
import { farOff } from "./price";

vi.mock("../../server/homes/actions", () => ({}));
vi.mock("next/navigation", () => ({}));

it("asks about a price with a digit too many or too few, and about no other", () => {
  expect(farOff(115_000, 1_150_000, true)).toEqual({ harmless: true, text: "That's $1,035,000 less than now. Buyers you've invited will hear of it.", title: "Save $115,000?" });
  expect(farOff(11_500_000, 1_150_000, false)).toMatchObject({ text: "That's $10,350,000 more than now." });
  // The first price of all, a removed one, one the server refuses, and every ordinary change.
  expect([farOff(900_000, null, true), farOff(0, 1_150_000, true), farOff(500, 1_150_000, true), farOff(575_000, 1_150_000, true), farOff(2_300_000, 1_150_000, true)]).toEqual([null, null, null, null, null]);
});
