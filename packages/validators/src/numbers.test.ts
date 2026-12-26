import { describe, expect, it } from "vitest";
import { optionalMoney, optionalNumber } from "./numbers";

describe("what people type as a number", () => {
  it("is an amount of money in every usual spelling", () => {
    const money = optionalMoney();
    expect(["1,150,000", "$ 850,000", "850k", "$1.2M", "1.25 m", " 900000 ", "1.15m", "925,000.40", "", "  "].map((typed) => money.parse(typed)))
      .toEqual([1_150_000, 850_000, 850_000, 1_200_000, 1_250_000, 900_000, 1_150_000, 925_000, undefined, undefined]);
    for (const wrong of ["a lot", "850kk", "-5", "1.2.3m", "2,5", "200m"]) expect(money.safeParse(wrong).success, wrong).toBe(false);
  });

  it("is a whole or a half one, as the field allows", () => {
    const [rooms, baths] = [optionalNumber({ like: "3", max: 20 }), optionalNumber({ like: "2.5", max: 20, step: 0.5 })];
    expect([rooms.parse("3"), rooms.parse(""), baths.parse("2.5")]).toEqual([3, undefined, 2.5]);
    expect([rooms.safeParse("2.5").success, rooms.safeParse("21").success, baths.safeParse("2.3").success]).toEqual([false, false, false]);
  });
});
