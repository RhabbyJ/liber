import { EMPTY_TERMS, type LoiTerms } from "@liber/validators/src/loi-terms";
import { expect, it } from "vitest";
import { plainSpaces } from "../../lib/format";
import { nextLines } from "./next-lines";

const terms: LoiTerms = {
  ...EMPTY_TERMS, appraisalDays: 17, closingDays: 30, disclosureDays: 7, financing: { loan: "CONVENTIONAL", note: "", type: "LOAN" }, inspectionDays: 10, loanDays: 17, price: 128_500_000,
};
const lines = (more: Partial<LoiTerms> = {}, role: "BUYER" | "SELLER" = "BUYER", contractAt: string | null = null) => nextLines({ ...terms, ...more }, { contractAt, name: "Nora", role }).map(plainSpaces);

it("tells a buyer the way to the keys, with the numbers of the letter", () => {
  expect(lines()).toEqual([
    "You and Nora choose who prepares the purchase agreement, often a real estate attorney or an agent, and give them this LOI.",
    "You both read the agreement and decide. Only that agreement binds you.",
    "You pay the deposit of $38,550 to an escrow company, usually within three business days of the contract.",
    "Nora gives you the disclosures California asks for. You have 7 days to read them.",
    "You give your lender the contract, so that the loan can go ahead.",
    "You have 10 days to inspect the home, 17 days for the appraisal and 17 days to get the loan approved.",
    "About 30 days after the contract the money is paid out, the deed is recorded, and you get the keys.",
  ]);
});

it("says nothing of a loan or of checks that are not in the letter, and tells a seller their part", () => {
  const cash = { appraisalDays: null, closingDays: null, disclosureDays: null, financing: { type: "CASH" }, inspectionDays: null, loanDays: null, possession: { days: 3, type: "LATER" } } as const;
  expect(lines({ ...cash, escrowCompany: { company: "Sunset Escrow", email: "", name: "", phone: "" } }, "SELLER").slice(2)).toEqual([
    "Nora pays the deposit of $38,550 to Sunset Escrow, usually within three business days of the contract.",
    "You give Nora the disclosures California asks for.",
    "At the closing the money is paid out, the deed is recorded.",
  ]);
});

it("goes by days once there is a contract", () => {
  const rest = lines({ appraisalDays: null, loanDays: null }, "SELLER", "2027-01-05T18:00:00Z");
  expect(rest).toHaveLength(4);
  expect(rest.at(-2)).toBe("Nora has until Jan 15, 2027 to inspect the home.");
  expect(rest.at(-1)).toBe("Around Feb 4, 2027 the money is paid out, the deed is recorded, and you hand over the keys.");
});
