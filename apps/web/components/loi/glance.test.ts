import { firstTerms, NO_CONTACT, paidBy, type LoiTerms } from "@liber/validators/src/loi-terms";
import { describe, expect, it } from "vitest";
import { firstLetterInShort, glanceAt, glanceLine } from "./glance";

const TERMS = firstTerms({ downPayment: null, financing: "CONVENTIONAL", hoaMonthly: null, price: 1_250_000 });
const say = (terms: Partial<LoiTerms>) => glanceLine(glanceAt({ ...TERMS, ...terms }));

describe("a letter in one line", () => {
  it("says how it is paid, when it closes, and what the buyer can still step back for", () => {
    expect(say({})).toEqual(["Conventional loan, 20% down", "Closes in 30 days", "3 contingencies"]);
    expect(say({ closingDays: null })).toEqual(["Conventional loan, 20% down", "3 contingencies"]);
  });

  it("does not hide a condition the sale depends on", () => {
    const saleConditions = "Only if the sale of my current home closes first.";
    expect(say({ saleConditions }).at(-1)).toBe("3 contingencies, with a condition");
    expect(say({ appraisalDays: null, inspectionDays: null, loanDays: null, saleConditions }).at(-1)).toBe("No contingencies, but a condition");
    expect([glanceAt({ ...TERMS, saleConditions }).condition, glanceAt(TERMS).condition]).toEqual([saleConditions, null]);
  });

  it("tells a seller that it is them who lend", () => {
    const terms: LoiTerms = { ...TERMS, financing: { amortizationMonths: null, balloonMonth: null, interestOnly: false, note: "", rateBps: 600, termMonths: 120, type: "SELLER" }, lender: null };
    expect([glanceAt(terms, "SELLER").paying, glanceAt(terms, "BUYER").paying]).toEqual(["You lend $1,000,000, 20% down", "The seller lends $1,000,000, 20% down"]);
  });
});

describe("a first letter before it goes out", () => {
  const rows = (terms: Partial<LoiTerms>) => firstLetterInShort({ ...TERMS, buyerName: "Maya Rivera", city: "YES", lender: { ...NO_CONTACT, company: "Sample Bank" }, ...terms }).map(({ changed, label, was }) => [label, changed, was]);
  const USUAL = ["Price", "Financing", "Closing", "Contingencies"].map((label) => [label, false, undefined]);

  it("is four lines when everything is as usual", () => {
    for (const financing of ["CASH", "CONVENTIONAL", "OTHER"] as const) expect(rows(firstTerms({ downPayment: 300_000, financing, hoaMonthly: 400, price: 1_250_000 }))).toEqual(USUAL);
  });

  it("names every answer that is not the usual one, without marking it as a change", () => {
    const labels = rows({
      agent: { ...NO_CONTACT, license: "", name: "Ana Diaz" }, agentFee: { amount: { bps: 250 }, payer: "SELLER" }, credit: { cents: 500_000, note: "" }, included: ["Refrigerator"], saleConditions: "Only if my home sells.",
      title: paidBy("BUYER"),
    }).slice(USUAL.length);
    expect(labels).toEqual(["Seller credit", "Title insurance", "Buyer's agent commission", "Stays in the home", "Conditions of the sale"].map((label) => [label, false, undefined]));
  });
});
