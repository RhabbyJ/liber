import { OLD_LETTERS } from "@liber/validators/src/loi-old-letters.fixture";
import { firstTerms, NO_CONTACT, paidBy, readTerms, withPrice, type LoiTerms } from "@liber/validators/src/loi-terms";
import { describe, expect, it } from "vitest";
import { canGo, hintFor, nameOf, openPoints, openWords, readLetter, toAsking } from "./fields";
import { glanceAt, glanceLine } from "./glance";

const first = firstTerms({ downPayment: null, financing: "CONVENTIONAL", hoaMonthly: null, price: 1_150_000 });
const RICH: LoiTerms = {
  ...first,
  agent: { ...NO_CONTACT, license: "01234567", name: "Ana Diaz", phone: "310 555 0100" }, agentFee: { amount: { bps: 250 }, payer: "SELLER" }, buyerContact: { ...NO_CONTACT, email: "ella@example.com" }, buyerName: "Ella Estes",
  city: "YES", credit: { cents: 750_000, note: "Instead of a new roof" }, death: { answer: "NO", fromSeller: true }, down: { cents: 20_000_050 }, escrow: { buyerCents: 180_000, payer: "SPLIT", sellerCents: 200_000 },
  financing: { amortizationMonths: 360, balloonMonth: 84, interestOnly: false, note: "", rateBps: 625, termMonths: 90, type: "SELLER" }, included: ["Refrigerator", "Washer and dryer"], itemsCharge: paidBy("BUYER", 50_000),
  lender: null, possession: { cents: 0, days: 1, paid: "ESCROW", type: "RENT_BACK" }, titleDays: null,
  warranty: { ...paidBy("SELLER"), company: "Acme", extras: "Pool", maximumCents: 65_000, note: "" },
};
const lines = (terms: LoiTerms, before?: LoiTerms) => readLetter(terms, before).flatMap(({ rows }) => rows);

describe("a letter in words", () => {
  it("says every term the way one would say it", () => {
    expect(lines(RICH).map(({ label, note, value }) => `${label}: ${value}${note ? ` (${note})` : ""}`)).toEqual([
      "Price: $1,150,000",
      "Financing: The seller lends $949,999.50 (6.25% interest · for 90 months · payments spread over 30 years · rest due after 7 years)",
      "Down payment: $200,000.50 (17.4% of the price)",
      "Deposit: $34,500 (3% of the price)",
      "Seller credit: $7,500 (Instead of a new roof)",
      "Closing: 30 days after the contract",
      "Inspection contingency: 10 days",
      "Appraisal contingency: 17 days",
      "Loan contingency: 17 days",
      "Review of disclosures: 7 days",
      "Review of the title report: None",
      "Possession: Seller stays 1 day after closing (Without rent)",
      "Escrow fee: Each pays their own (Quoted: buyer $1,800, seller $2,000)",
      "Title insurance: Seller pays",
      "Transfer tax: Seller pays",
      "Inside the City of Los Angeles: Yes",
      "Required safety fixes: Seller pays",
      "Home warranty: Seller pays, up to $650 (Acme · with pool)",
      "Buyer's agent commission: 2.5% ($28,750), paid by the seller",
      "Stays in the home: Refrigerator, washer and dryer",
      "Charge for what stays: Buyer pays (Quoted: buyer $500)",
      "Death on the property: No (The seller's answer)",
      "Legal name: Ella Estes",
      "Contact: ella@example.com",
      "Agent: Ana Diaz (310 555 0100 · License 01234567)",
    ]);
  });

  it("speaks to whoever reads it", () => {
    const lent = (reader?: "BUYER" | "SELLER") => readLetter(RICH, null, reader).flatMap(({ rows }) => rows).find(({ key }) => key === "financing")!.value;
    expect([lent("SELLER"), lent("BUYER"), lent()]).toEqual(["You lend $949,999.50", "The seller lends $949,999.50", "The seller lends $949,999.50"]);
    expect([hintFor("inspectionDays", "BUYER"), hintFor("inspectionDays", "SELLER")]).toEqual([
      "Time to have the home inspected, and to step back.", "Time for the buyer to have the home inspected, and to step back.",
    ]);
  });

  it("calls a loan by the name the buyer gave it", () => {
    const loan = (financing: Partial<Extract<LoiTerms["financing"], { type: "LOAN" }>>) => {
      const { note, value } = lines({ ...first, financing: { loan: "OTHER", note: "", type: "LOAN", ...financing } }).find(({ key }) => key === "financing")!;
      return [value, note];
    };
    expect(loan({ note: "Loan from the family" })).toEqual(["Loan from the family", "Loan of $920,000"]);
    expect(loan({ note: "A loan from my family that is written down with a lawyer" })).toEqual(["Other loan", "Loan of $920,000 · A loan from my family that is written down with a lawyer"]);
    expect(loan({ loan: "VA", note: "Points paid" })).toEqual(["VA loan", "Loan of $920,000 · Points paid"]);
    const eighth: LoiTerms = { ...RICH, financing: { ...RICH.financing, rateBps: 612.5 } as LoiTerms["financing"] };
    expect(lines(eighth).find(({ key }) => key === "financing")!.note).toMatch(/^6\.125% interest/);
  });

  it("asks about a death with the reason for it, never as one item of a list", () => {
    expect(openWords(["warranty", "death", "condition"], "Nora")).toEqual([
      "Home warranty and repairs.", "California asks sellers to say whether somebody died in the home in the last three years. Nora hasn't said anything about it yet.",
    ]);
    expect(openWords(["death"], "You")).toEqual([expect.stringMatching(/ You haven't said anything about it yet\.$/)]);
    expect(openWords(["warranty"], "Nora")).toHaveLength(1);
  });

  it("says how far a price is from the asking price", () => {
    expect([1_210_000, 1_285_000, 1_300_000].map((price) => toAsking(price, 1_285_000))).toEqual(["$75,000 below asking", "Your asking price", "$15,000 above asking"]);
    expect(toAsking(1_210_000, 1_285_000, { at: "", to: "your asking price" })).toBe("$75,000 below your asking price");
  });

  it("does no sums with a price that is still being typed", () => {
    const half: LoiTerms = { ...first, down: { cents: 26_000_000 }, price: 11_300 };
    expect(lines(half).filter(({ key }) => key === "down" || key === "financing").map(({ note, value }) => [value, note])).toEqual([["Conventional loan", undefined], ["$260,000", undefined]]);
    expect(glanceAt(half).paying).toBe("Conventional loan");
    expect(glanceAt({ ...half, price: 113_500_000 }).paying).toBe("Conventional loan, 22.9% down");
  });

  it("leaves nothing out of older letters, and no holes in them", () => {
    for (const { terms } of Object.values(OLD_LETTERS)) {
      const said = lines(readTerms(terms)).map(({ note = "", value }) => `${value} ${note}`);
      expect(said.length).toBeGreaterThan(12);
      expect(said.join("\n")).not.toMatch(/undefined|null|NaN|Infinity|\$0\b|\b0 days/);
    }
  });

  it("marks what somebody changed, says what stood there before, and lets the rest follow", () => {
    const next: LoiTerms = { ...withPrice(RICH, 120_000_000), agent: null, agentFee: null, credit: { cents: 750_000, note: "" }, special: "Keys at noon.", warranty: null };
    const different = lines(next, RICH).filter(({ changed, was }) => changed || was);
    expect(different.map(({ changed, key, value, was }) => [key, changed, value, was])).toEqual([
      ["price", true, "$1,200,000", "$1,150,000"],
      ["financing", false, "The seller lends $991,303.83", "The seller lends $949,999.50"],
      ["down", false, "$208,696.17", "$200,000.50"],
      ["deposit", false, "$36,000", "$34,500"],
      ["credit", true, "$7,500", "Instead of a new roof"],
      ["warranty", true, "No longer in the LOI", "Seller pays, up to $650"],
      ["agentFee", true, "No longer in the LOI", "2.5% ($28,750), paid by the seller"],
      ["special", true, "Keys at noon.", "not discussed"],
      ["agent", true, "None", "Ana Diaz"],
    ]);
    expect(lines(RICH, RICH).some(({ changed, was }) => changed || was !== undefined)).toBe(false);
  });

  it("names what two people still have to talk about, once", () => {
    expect(openPoints(first).map(nameOf)).toEqual([
      "seller credit", "whether the home is inside the City of Los Angeles", "home warranty", "escrow company", "title company", "what stays in the home", "repairs", "whether somebody died in the home",
    ]);
    // With an HOA its fees belong to that, without one nobody mentions them.
    expect(openPoints({ ...first, hoaTransfer: paidBy(null) })).toContain("hoaTransfer");
    expect(lines(first).some(({ key }) => key.startsWith("hoa"))).toBe(false);
    expect(openPoints(RICH).map(nameOf)).toEqual(["escrow company", "title company", "repairs"]);
    // What was just taken out stands above, as taken out.
    expect(openPoints({ ...RICH, warranty: null }).map(nameOf)).toContain("home warranty");
    expect(openPoints({ ...RICH, warranty: null }, RICH).map(nameOf)).toEqual(["escrow company", "title company", "repairs"]);
    expect(lines({ ...RICH, warranty: null }, RICH).filter(({ gone }) => gone).map(({ key }) => key)).toEqual(["warranty"]);
  });

  it("lets an extra go with one press, and nothing a letter needs", () => {
    expect([canGo("warranty", RICH), canGo("warranty", first), canGo("escrow", RICH), canGo("closingDays", RICH)]).toEqual([true, false, false, false]);
  });
});

describe("a letter at a glance", () => {
  it("says how it is paid, when it closes, and what the buyer can still step back for", () => {
    expect(glanceLine(glanceAt(first))).toEqual(["Conventional loan, 20% down", "Closes in 30 days", "3 contingencies"]);
    const cash = { ...firstTerms({ downPayment: null, financing: "CASH", hoaMonthly: null, price: 1_150_000 }), closingDays: 1 };
    expect(glanceLine(glanceAt(cash))).toEqual(["Cash", "Closes in 1 day", "1 contingency"]);
    expect(glanceLine(glanceAt({ ...cash, inspectionDays: null })).at(-1)).toBe("No contingencies");
    expect(glanceAt(RICH)).toMatchObject({ credit: "$7,500", possession: "Seller stays 1 day after closing" });
  });
});
