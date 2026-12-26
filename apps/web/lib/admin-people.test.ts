import { expect, it } from "vitest";
import { peopleHref, peopleQuery } from "./admin-people";

it("reads an address and leaves out what does not exist", () => {
  expect(peopleQuery({ page: "3", q: " maya ", role: "buyer", state: "hidden" })).toEqual({ page: 3, q: "maya", role: "buyer", state: "hidden" });
  expect(peopleQuery({ page: "-2", q: ["a", "b"], role: "owner", state: "x" })).toEqual({ page: 1, q: "a", role: "", state: "" });
  for (const page of ["0", "x", "1e99", ""]) expect(peopleQuery({ page }).page).toBeGreaterThanOrEqual(1);
});

it("writes only what was chosen, and reads its own addresses", () => {
  expect(peopleHref({})).toBe("/admin/people");
  const query = { page: 2, q: "o'neil & co", role: "seller", state: "held" };
  const { searchParams } = new URL(peopleHref(query), "http://x");
  expect(peopleQuery(Object.fromEntries(searchParams))).toEqual(query);
});
