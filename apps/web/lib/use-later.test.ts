import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLater } from "./use-later";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Somebody types a price, which was empty before. */
function typing() {
  const said: (number | null)[] = [];
  const say = (value: number | null) => { said.push(value); };
  const price = createLater<number | null>(say, null, 0);
  return { price, said, shows: (value: number | null, turn: number) => price.follow(say, value, turn) };
}

it("says what was typed once they pause, or at once when they go away", () => {
  const { price, said } = typing();
  for (const value of [9, 90, 900]) { price.later(value, 500); vi.advanceTimersByTime(400); }
  expect(said).toEqual([]);
  vi.advanceTimersByTime(100);
  expect(said).toEqual([900]);
  price.later(950, 500);
  price.flush();
  vi.advanceTimersByTime(1_000);
  expect(said).toEqual([900, 950]);
});

it("keeps what they typed on while the page catches up with what was said, and drops it when another value comes", () => {
  const { price, said, shows } = typing();
  price.later(900, 0);
  vi.advanceTimersByTime(0);
  price.later(950, 500);
  shows(null, 0); // drawn once more, for another reason
  shows(900, 0);
  vi.advanceTimersByTime(500);
  expect(said).toEqual([900, 950]);
  price.later(700, 500);
  shows(null, 0);
  price.flush();
  expect(said).toEqual([900, 950]);
});

it("drops it when Back leads to another page of the search, although the filter was empty there as well", () => {
  const { price, said, shows } = typing();
  price.later(900, 500);
  shows(null, 1);
  price.flush();
  vi.advanceTimersByTime(1_000);
  expect(said).toEqual([]);
});

it("keeps it where the page never says what counts", () => {
  const said: number[] = [];
  const say = (value: number) => { said.push(value); };
  const price = createLater(say);
  price.later(900, 0);
  vi.advanceTimersByTime(0);
  price.later(950, 500);
  price.follow(say);
  vi.advanceTimersByTime(500);
  expect(said).toEqual([900, 950]);
});

it("says it to the page as it is by then", () => {
  const { price, said } = typing();
  const later: (number | null)[] = [];
  price.later(900, 500);
  price.follow((value) => { later.push(value); }, null, 0);
  vi.advanceTimersByTime(500);
  expect([said, later]).toEqual([[], [900]]);
});
