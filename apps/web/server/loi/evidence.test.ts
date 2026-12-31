import { expect, it } from "vitest";
import type { LoiTerms } from "@liber/validators";
import type { LetterState } from "../../components/loi/types";
import { unprovenIn } from "./evidence";

const paid = (type: "CASH" | "LOAN" | "OTHER") => ({ financing: { type } }) as Pick<LoiTerms, "financing">;
const says = (type: "CASH" | "LOAN" | "OTHER", badges: ("ID_VERIFIED" | "PRE_APPROVED" | "VERIFIED_FUNDS")[] = [], state: LetterState = "mine") =>
  unprovenIn(state, paid(type), badges.map((badge) => ({ type: badge }) as never));

it("tells a seller when nobody has checked the money, and stops once it no longer counts", () => {
  expect([says("CASH"), says("CASH", ["PRE_APPROVED", "ID_VERIFIED"]), says("CASH", ["VERIFIED_FUNDS"])]).toEqual(["No proof of funds checked", "No proof of funds checked", null]);
  expect([says("LOAN"), says("LOAN", ["PRE_APPROVED"]), says("OTHER")]).toEqual(["Pre-approval not checked yet", null, null]);
  expect((["theirs", "aligned", "contract", "sold", "fell", "declined", "expired"] as LetterState[]).map((state) => says("CASH", [], state) !== null)).toEqual([true, true, false, false, false, false, false]);
});
