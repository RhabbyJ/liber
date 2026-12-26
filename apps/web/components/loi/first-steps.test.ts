import { checkTerms, firstTerms, NO_CONTACT, withFinancing } from "@liber/validators/src/loi-terms";
import { expect, it } from "vitest";
import { STEPS } from "./first-steps";

it("the questions of a first letter ask for everything that has no usual answer", () => {
  const asked = STEPS.flatMap(({ lines }) => lines);
  const begun = (financing: "CASH" | "CONVENTIONAL" | "OTHER") => firstTerms({ downPayment: null, financing, hoaMonthly: null, price: null });
  const lent = withFinancing(begun("CONVENTIONAL"), { amortizationMonths: 360, balloonMonth: null, interestOnly: false, note: "", rateBps: null, termMonths: null, type: "SELLER" });
  const helped = { ...begun("CASH"), agent: { ...NO_CONTACT, license: "" } };
  for (const terms of [begun("CASH"), begun("CONVENTIONAL"), begun("OTHER"), lent, helped]) {
    const missing = Object.keys(checkTerms(terms));
    expect(missing).toEqual(expect.arrayContaining(["buyerContact", "buyerName", "city", "price"]));
    expect(missing.filter((key) => !asked.includes(key as (typeof asked)[number]))).toEqual([]);
  }
});
