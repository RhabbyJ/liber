import { expect, it } from "vitest";
import { sameNames } from "./same-names";

it("finds the names two people have", () => {
  expect([...sameNames([{ name: "Omar R." }, { name: "Maya R." }, { name: "Omar R." }, { name: "Omar R." }])]).toEqual(["Omar R."]);
  expect(sameNames([{ name: "Omar R." }, { name: "Maya R." }]).size).toBe(0);
});
