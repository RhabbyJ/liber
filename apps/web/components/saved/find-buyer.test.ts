import { expect, it } from "vitest";
import { findsBuyer } from "./find-buyer";

const maya = { note: "Wants a Saturday tour. Likes the kitchen, José too", person: { code: "K7Q2M9XW4T1B", name: "Maya R." } };
const finds = (typed: string, buyer: { note: string | null; person: { code: string; name: string } } = maya) => findsBuyer(typed)(buyer);

it("finds a buyer by the beginnings of words, in any order, in the name, the code or the note", () => {
  for (const typed of ["may", "MAYA R", "satur tour", "tour maya", "k7q2", "jose", "José", " ", ""]) expect([typed, finds(typed)]).toEqual([typed, true]);
  for (const typed of ["aya", "maya z", "sunday", "tours"]) expect([typed, finds(typed)]).toEqual([typed, false]);
});

it("reads notes in any alphabet, and copes without one", () => {
  const li = { note: "周六看房", person: { code: "A", name: "Li W." } };
  expect([finds("周六", li), finds("周日", li)]).toEqual([true, false]);
  expect([finds("li", { ...li, note: null }), finds("周六", { ...li, note: null })]).toEqual([true, false]);
});
