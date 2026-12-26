import { expect, it } from "vitest";
import { amountIn, dollarsOf, percentIn, shareOf, shareText } from "./down-payment";

it("knows both, the dollars and the share, once there is a price", () => {
  expect(shareOf(170_000, 850_000)).toBe(20);
  expect(dollarsOf(3.5, 733_333)).toBe(25_667);
  for (const price of [null, 0, 85, 8_500]) expect([shareOf(170_000, price), dollarsOf(20, price)]).toEqual([null, null]);
  expect([shareOf(null, 850_000), shareOf(0, 850_000), dollarsOf(null, 850_000), dollarsOf(0, 850_000)]).toEqual([null, null, null, null]);
});

it("knows no share above the price: a zero too few in it would become dollars that nobody typed", () => {
  expect([shareOf(200_000, 150_000), shareOf(150_000, 150_000), shareOf(200_000, 1_600_000)]).toEqual([null, 100, 12.5]);
});

it("keeps the share exactly while the price changes, and the dollars for the same price", () => {
  const share = shareOf(333_333, 1_000_000);
  expect([900_000, 1_300_000, 1_000_000].map((price) => dollarsOf(share, price))).toEqual([300_000, 433_333, 333_333]);
});

it("writes a share as people say it", () => {
  expect([20, 3.5, 3.25, 100 / 6, shareOf(25_667, 733_333)!, 100].map(shareText)).toEqual(["20", "3.5", "3.25", "16.7", "3.5", "100"]);
});

it("takes percent in the box for dollars", () => {
  expect(["20%", "3.5 %", "$20%", " 20 % ", ".5%", "200%"].map((text) => percentIn(text, false))).toEqual([20, 3.5, 20, 20, 0.5, 200]);
  expect(["20", "3.5", "100", "$20"].map((text) => percentIn(text, true))).toEqual([20, 3.5, 100, 20]);
  expect(["2", "20", "170,000", "170k", ""].map((text) => percentIn(text, false))).toEqual([null, null, null, null, null]);
  expect(["101", "170", "170,000", "1.2m", "0", "0%", "%", ""].map((text) => percentIn(text, true))).toEqual([null, null, null, null, null, null, null, null]);
});

it("reads a comma in the box for percent as people mean it", () => {
  expect(["3,5", "12,75", ",5", "3,", "3.5", "20", "170,000", "17,000", "1,000,000", "", ",", "3.5.1"].map(amountIn)).toEqual([3.5, 12.75, 0.5, 3, 3.5, 20, 170_000, 17_000, 1_000_000, null, null, null]);
});
