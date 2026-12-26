import { expect, it } from "vitest";
import { findsHome } from "./property-find";

it("finds a home by any part of its address, however it is written", () => {
  const homes = ["1248 N Lake Ave, Unit 4B, Pasadena, CA 91104", "77 Oak Grove Dr, Altadena, CA 91001", "5 Via Peña, Los Angeles, CA 90042"];
  const found = (typed: string) => homes.flatMap((home, index) => (findsHome(typed)(home) ? [index] : []));
  expect(["", "lake", "1248 north lake avenue", "4b", "oak alta", "910", "pena", "grove pasadena", "ake"].map(found)).toEqual([[0, 1, 2], [0], [0], [0], [1], [1], [2], [], []]);
});
