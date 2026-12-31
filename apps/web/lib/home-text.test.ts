import { describe, expect, it } from "vitest";
import type { Wishes } from "./match";
import { foundText, lotText, priceMove, wishList } from "./home-text";

const NOTHING: Wishes = {
  areas: [], bathroomsMin: null, bedroomsMin: null, budgetMax: 1_000_000, budgetMin: null, conditions: [], homeTypes: [], lotSizeMax: null, lotSizeMin: null,
  mustHaves: [], niceToHaves: [], squareFeetMax: null, squareFeetMin: null, yearBuiltMin: null,
};
const wish = (key: string, wishes: Partial<Wishes>) =>
  wishList({ downPayment: null, financing: null, timeline: null, wishes: { ...NOTHING, ...wishes } }).find((fact) => fact.key === key)?.value;

describe("what a buyer asked for, in words", () => {
  it("says sizes the way people read them", () => {
    expect(wish("size", { squareFeetMin: 1_500 })).toBe("1,500 sqft or more");
    expect(wish("size", { squareFeetMax: 2_400, squareFeetMin: 1_500 })).toBe("1,500 to 2,400 sqft");
    expect(wish("lot", { lotSizeMax: 43_560, lotSizeMin: 10_890 })).toBe("1/4 to 1 acre");
    expect(wish("lot", { lotSizeMax: 21_780, lotSizeMin: 5_000 })).toBe("5,000 sqft to 1/2 acre");
    expect(wish("lot", { lotSizeMax: 87_120, lotSizeMin: 43_560 })).toBe("1 acre to 2 acres");
    expect(wish("lot", { lotSizeMax: 87_120 })).toBe("Up to 2 acres");
  });

  it("leaves out what they left open", () => {
    expect(wishList({ downPayment: null, financing: null, timeline: null, wishes: NOTHING }).map(({ key }) => key)).toEqual(["budget", "type"]);
  });
});

it("says how far a price has moved since the invite", () => {
  expect(priceMove({ price: 1_050_000, priceAtInvite: 1_100_000 })).toEqual({ down: true, text: "Down $50,000 since your invite" });
  expect(priceMove({ price: 1_100_500, priceAtInvite: 1_100_000 })?.text).toBe("Up $500 since your invite");
  expect([priceMove({ price: 1_100_000 }), priceMove({ price: null, priceAtInvite: 1_100_000 }), priceMove({ price: 1, priceAtInvite: 1 })]).toEqual([null, null, null]);
});

it("gives a lot in acres from half an acre on", () => {
  expect([6_098, 21_780, 43_000, 43_560, 44_000, 65_340].map(lotText)).toEqual(["6,098 sqft lot", "0.5 acre lot", "1 acre lot", "1 acre lot", "1 acre lot", "1.5 acre lot"]);
});

it("says that buyers fit only once the home says what they ask about first", () => {
  const home = { baths: 2, beds: 3, lotSize: null, price: 900_000, squareFeet: 1_500, type: "HOME" } as const;
  expect([foundText(home, { close: 0, exact: 1 }), foundText(home, { close: 0, exact: 17 })]).toEqual(["1 buyer fits", "17 buyers fit"]);
  expect([foundText({ ...home, price: null }, { close: 0, exact: 17 }), foundText({ ...home, beds: null }, { close: 3, exact: 1 })]).toEqual(["17 buyers look for a home here", "1 buyer looks for a home here"]);
  expect([foundText({ ...home, price: null }, { close: 1, exact: 0 }), foundText(home, { close: 0, exact: 0 })]).toEqual(["No buyer fits yet, 1 comes close", "No buyer fits yet"]);
});
