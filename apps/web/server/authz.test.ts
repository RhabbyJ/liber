import { expect, it } from "vitest";
import { missingSide, type AppRole, type Side } from "./authz";

it.each<[AppRole[], Side | null]>([
  [["BUYER"], "SELLER"], [["SELLER"], "BUYER"], [["BUYER", "ADMIN"], "SELLER"], [["SELLER", "ADMIN"], "BUYER"],
  [["BUYER", "SELLER"], null], [["ADMIN"], null], [[], null],
])("the side that %s can still get: %s", (roles, side) => expect(missingSide({ roles })).toBe(side));
