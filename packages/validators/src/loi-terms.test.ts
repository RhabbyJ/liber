import { describe, expect, it } from "vitest";
import { loiDraftSchema, loiSellerSchema, loiTermsSchema } from "./loi";
import { OLD_LETTERS } from "./loi-old-letters.fixture";
import { changedKeys, checkTerms, EMPTY_TERMS, firstTerms, nextTerms, NO_CONTACT, paidBy, readTerms, reusablePart, reusableTerms, withFinancing, withPayer, withPrice, type LoiTerms } from "./loi-terms";

const start = (more: Partial<Parameters<typeof firstTerms>[0]> = {}) => firstTerms({ downPayment: 250_000, financing: "CONVENTIONAL", hoaMonthly: null, price: 1_000_000, ...more });
const ready: LoiTerms = { ...start(), buyerContact: { ...NO_CONTACT, email: "ella@example.test" }, buyerName: "Ella Estes", city: "NO", lender: { ...NO_CONTACT, company: "Sample Bank", phone: "(555) 010-0100" } };
const problems = (more: Partial<LoiTerms>) => checkTerms({ ...ready, ...more });

describe("a first letter", () => {
  it("starts from the home and the buyer's own way of paying", () => {
    expect(start()).toMatchObject({ appraisalDays: 17, closingDays: 30, deposit: { bps: 300 }, down: { cents: 25_000_000 }, financing: { loan: "CONVENTIONAL", type: "LOAN" }, inspectionDays: 10, loanDays: 17, price: 100_000_000 });
    expect(start({ financing: "CASH" })).toMatchObject({ appraisalDays: null, down: null, financing: { type: "CASH" }, lender: null, loanDays: null });
    expect(start({ financing: null })).toMatchObject({ financing: { loan: "CONVENTIONAL" } });
  });

  it("falls back to 20% down when the profile has no sum, or one that would pay for the whole home", () => {
    for (const downPayment of [null, 0, 1_000_000, 2_000_000]) expect(start({ downPayment }).down).toEqual({ bps: 2_000 });
    expect(start({ price: null })).toMatchObject({ down: { bps: 2_000 }, price: null });
  });

  it("asks about HOA fees only where there is an HOA", () => {
    expect([start().hoaTransfer.payer, start({ hoaMonthly: 400 }).hoaTransfer.payer, start({ hoaMonthly: 400 }).hoaDocuments.payer]).toEqual(["NONE", null, "SELLER"]);
  });

  it("lacks only what nobody may fill in for the buyer", () => {
    expect(Object.keys(checkTerms(start())).sort()).toEqual(["buyerContact", "buyerName", "city", "lender"]);
    expect(checkTerms(ready)).toEqual({});
  });
});

describe("changing terms", () => {
  it("keeps the share of the down payment when somebody names another price", () => {
    expect(withPrice({ ...ready, down: { bps: 2_000 } }, 105_000_000).down).toEqual({ bps: 2_000 });
    expect(withPrice(ready, 105_000_000).down).toEqual({ cents: 26_250_000 });
    expect(withPrice({ ...ready, price: 95_000_000, down: { cents: 15_000_000 } }, 96_111_100).down).toEqual({ cents: 15_175_400 });
    expect(withPrice(ready, null)).toMatchObject({ down: { cents: 25_000_000 }, price: null });
  });

  it("brings what belongs to a way of paying, and drops what does not", () => {
    const cash = withFinancing(ready, { type: "CASH" });
    expect(cash).toMatchObject({ appraisalDays: null, down: null, lender: null, loanDays: null });
    expect(withFinancing(cash, { loan: "FHA", note: "", type: "LOAN" })).toMatchObject({ appraisalDays: 17, down: { bps: 2_000 }, lender: NO_CONTACT, loanDays: 17 });
    // Another kind of loan changes nothing else.
    expect(withFinancing({ ...ready, loanDays: 21 }, { loan: "FHA", note: "", type: "LOAN" })).toMatchObject({ lender: ready.lender, loanDays: 21 });
  });

  it("hands a quote to whoever pays now", () => {
    expect(withPayer(paidBy("SELLER", 100_001), "SPLIT")).toEqual({ buyerCents: 50_001, payer: "SPLIT", sellerCents: 50_000 });
    expect(withPayer({ buyerCents: 40, payer: "SPLIT", sellerCents: 60 }, "BUYER")).toEqual(paidBy("BUYER", 100));
    expect(withPayer({ buyerCents: 40, payer: "SPLIT", sellerCents: null }, "BUYER")).toEqual(paidBy("BUYER"));
    expect(withPayer(paidBy("BUYER", 100), "NONE")).toEqual(paidBy("NONE"));
  });

  it("finds what differs, whatever order the database gave the parts back in", () => {
    const stored = JSON.parse(JSON.stringify(ready, Object.keys({ ...ready, ...ready.lender, ...ready.financing, ...ready.escrow, bps: 0, cents: 0 }).sort().reverse())) as LoiTerms;
    expect(changedKeys(ready, readTerms(stored))).toEqual([]);
    expect(changedKeys(ready, { ...withPrice(ready, 90_000_000), included: ["Refrigerator"] })).toEqual(["included", "price"]);
    // A down payment that keeps its share of another price has only followed it. Any other one has changed.
    expect(changedKeys(ready, { ...withPrice(ready, 90_000_000), down: { cents: 20_000_000 } })).toEqual(["down", "price"]);
  });

  it("puts the usual deposit into every new version, and leaves out lines that somebody has emptied", () => {
    expect(nextTerms(readTerms(OLD_LETTERS[1].terms)).deposit).toEqual({ bps: 300 });
    expect(nextTerms({ ...ready, credit: { cents: null, note: "" }, escrowCompany: NO_CONTACT, itemsCharge: paidBy("BUYER", 5) })).toMatchObject({ credit: null, escrowCompany: null, itemsCharge: null });
    expect(nextTerms({ ...ready, credit: { cents: null, note: "Roof" } }).credit).toEqual({ cents: null, note: "Roof" });
  });
});

describe("terms of an earlier letter", () => {
  const first = firstTerms({ downPayment: null, financing: "CASH", hoaMonthly: 300, price: 900_000 });
  const company = { ...NO_CONTACT, company: "Bay Escrow" };
  const earlier: LoiTerms = {
    ...first, agent: { ...NO_CONTACT, license: "", name: "Ana Diaz" }, agentFee: { amount: { bps: 250 }, payer: "SELLER" }, buyerName: "Maya Rivera", city: "YES", closingDays: 21, condition: "As it is.",
    credit: { cents: 500_000, note: "Roof" }, escrow: paidBy("BUYER", 260_000), escrowCompany: company, hoaTransfer: paidBy("BUYER", 40_000), included: ["Refrigerator"], inspectionDays: null,
    itemsCharge: paidBy("BUYER", 10_000), possession: { days: 3, type: "LATER" }, special: "Keys at noon.", ulaCents: 7,
    warranty: { ...paidBy("SELLER"), company: "", extras: "Pool", maximumCents: 60_000, note: "" },
  };

  it("brings what people want again, and nothing about that home, its price or its people", () => {
    const next = reusableTerms(reusablePart(earlier), { ...first, city: "NO", escrow: paidBy("SPLIT", 500_000), price: 120_000_000 });
    // Not the credit, the warranty, a commission or a company: those were agreed for one home, one price or one person.
    expect(changedKeys({ ...first, city: "NO", price: 120_000_000 }, next).sort()).toEqual(["closingDays", "escrow", "hoaTransfer", "included", "inspectionDays", "itemsCharge", "possession", "special"]);
    // Quotes stay with the home they were given for; the ones of this letter follow whoever pays now.
    expect([next.hoaTransfer, next.escrow, next.itemsCharge]).toEqual([paidBy("BUYER"), paidBy("BUYER", 500_000), paidBy("BUYER")]);
  });

  it("leaves what the letter already says in words, and what does not apply to this home", () => {
    const here: LoiTerms = { ...firstTerms({ downPayment: null, financing: "CONVENTIONAL", hoaMonthly: null, price: 900_000 }), included: ["Dryer"], possession: { estoppel: true, note: "Until May", type: "TENANT" }, special: "Mine." };
    const next = reusableTerms(earlier, here);
    expect(next).toMatchObject({ appraisalDays: 17, hoaTransfer: { payer: "NONE" }, included: ["Dryer"], itemsCharge: null, loanDays: 17, possession: { type: "TENANT" }, special: "Mine." });
    expect(reusableTerms({ ...earlier, financing: here.financing, loanDays: 21 }, here)).toMatchObject({ appraisalDays: null, loanDays: 21 });
    // A rent was agreed for one home. Without one, somebody only stays a little longer.
    const stays = (cents: number, paid: "DAILY" | "ESCROW") => reusableTerms({ ...earlier, possession: { cents, days: 3, paid, type: "RENT_BACK" } }, first).possession;
    expect([stays(100, "ESCROW"), stays(0, "DAILY"), stays(0, "ESCROW")]).toEqual([{ type: "CLOSING" }, { type: "CLOSING" }, { cents: 0, days: 3, paid: "ESCROW", type: "RENT_BACK" }]);
  });
});

describe("letters from before", () => {
  it("says the same in the new shape", () => {
    expect(readTerms(OLD_LETTERS[1].terms)).toMatchObject({
      credit: { cents: 500_000, note: "Roof repair" }, death: null, deposit: { cents: 2_000_000 }, down: { cents: 25_000_000 }, escrow: { payer: "SELLER" }, financing: { loan: "CONVENTIONAL", type: "LOAN" },
      hoaDocuments: { payer: "NONE" }, lender: { company: "Sample Bank" }, loanDays: 21, price: 100_000_000, title: { payer: "SELLER" }, transferTax: { payer: "SELLER" },
    });
    expect(readTerms(OLD_LETTERS[3].terms)).toMatchObject({
      agent: { name: "Sample Agent" }, agentFee: { amount: { bps: 250 }, payer: "SELLER" }, costsNote: "Escrow quote from May", death: { answer: "NO", fromSeller: false },
      escrow: { buyerCents: 200_000, payer: "SPLIT", sellerCents: 210_000 }, escrowCompany: { company: "Sample Escrow" },
      transferTax: { payer: "SELLER", sellerCents: 110_000 }, warranty: { company: "Sample Warranty", extras: "Pool", maximumCents: 60_000, payer: "SELLER" },
    });
    expect(readTerms(OLD_LETTERS[5].terms)).toMatchObject({
      city: "YES", excluded: "Chandelier", included: ["Refrigerator", "Washer"], itemsCharge: null, possession: { cents: 300_000, days: 14, paid: "WEEKLY", type: "RENT_BACK" }, saleConditions: "Septic inspection by the seller",
    });
    expect(readTerms(OLD_LETTERS[7].terms)).toMatchObject({ city: null, death: { answer: "YES", fromSeller: true } });
  });

  it("holds nothing that is not part of a letter, whatever is stored", () => {
    const parts = Object.keys(EMPTY_TERMS).sort();
    const stored = { ...EMPTY_TERMS, buyerOther: 100, sellerAgent: { bps: 250 }, sellerOther: 200, special: "Keys at noon." };
    expect([Object.keys(readTerms(stored)).sort(), readTerms(stored).special]).toEqual([parts, "Keys at noon."]);
    for (const { terms } of Object.values(OLD_LETTERS)) expect(Object.keys(readTerms(terms)).sort()).toEqual(parts);
  });

  it("keeps a commission that was written in words", () => {
    const { terms } = OLD_LETTERS[3];
    const written = (commissionAmount: string) => readTerms({ ...terms, representation: { ...terms.representation, commissionAmount } });
    expect(written("as agreed with the agent")).toMatchObject({ agentFee: { amount: null }, costsNote: "Escrow quote from May\nBuyer's agent commission: as agreed with the agent" });
    expect(["$10,000", "123.45", " 3.25% ", "0", "101%", "1.234%", "-1%", "1e4"].map((amount) => written(amount).agentFee?.amount)).toEqual([{ cents: 1_000_000 }, { cents: 12_345 }, { bps: 325 }, { cents: 0 }, null, null, null, null]);
  });

  it("can be sent on once the questions of today are answered", () => {
    for (const { terms } of Object.values(OLD_LETTERS)) {
      const next = nextTerms(readTerms(terms));
      expect(loiTermsSchema.safeParse(next).success).toBe(true);
      expect(Object.keys(checkTerms(next)).filter((key) => !["city", "lender", "possession"].includes(key))).toEqual([]);
    }
  });

  it("gets a default for a term that did not exist yet", () => {
    const { special, ...older } = ready;
    expect(readTerms(older).special).toBe(EMPTY_TERMS.special);
    expect(special).toBe("");
  });
});

describe("what keeps a letter from being sent", () => {
  it("names the field and what to do", () => {
    expect(problems({ price: null })).toEqual({ price: { value: "Enter a price." } });
    // The server takes stray spaces away, so they count for nothing here either.
    expect(problems({ buyerName: " ", lender: { ...NO_CONTACT, company: " ", email: "loans@bank.example" } })).toEqual({
      buyerName: { value: "Enter your legal name, or the company's." }, lender: { company: "Name your lender." },
    });
    expect(problems({ down: { cents: 100_000_000 } })).toHaveProperty("down.value");
    expect(problems({ closingDays: 45, loanDays: 46 })).toEqual({ loanDays: { value: "The loan contingency ends after the closing (45 days)." } });
    expect(problems({ closingDays: 91 })).toHaveProperty("closingDays.value");
    expect(problems({ buyerContact: { ...NO_CONTACT, email: "ella@", phone: "12" } })).toEqual({ buyerContact: { email: "This email address is not complete.", phone: "This phone number is too short." } });
    expect(problems({ lender: NO_CONTACT })).toEqual({ lender: { company: "Name your lender.", email: "Add your lender's email or phone number." } });
    expect(problems({ financing: { loan: "OTHER", note: "", type: "LOAN" } })).toEqual({ financing: { note: "Say what kind of loan it is." } });
    expect(problems({ possession: { cents: 0, days: 5, paid: "WEEKLY", type: "RENT_BACK" } })).toEqual({ possession: { paid: "Rent is paid once at closing or monthly." } });
    expect(problems({ possession: { days: 366, type: "LATER" } })).toEqual({ possession: { days: "Enter 365 days or less." } });
    expect(problems({ agent: { ...NO_CONTACT, email: "a@example.test", license: "", name: "Ann" } })).toEqual({ agentFee: { amount: "Enter the commission, in percent or dollars.", payer: "Choose who pays the agent." } });
    expect(problems({ warranty: { ...paidBy(null), company: "", extras: "", maximumCents: null, note: "" } })).toEqual({ warranty: { maximumCents: "Enter the most it may cost.", payer: "Choose who pays for the warranty." } });
  });

  it("wants terms for a loan from the seller that add up", () => {
    const financing = { amortizationMonths: 360, balloonMonth: null, interestOnly: false, note: "", rateBps: 600, termMonths: 120, type: "SELLER" as const };
    const sellerLoan = (more: Partial<typeof financing> | { balloonMonth: number; rateBps: null }) => problems({ financing: { ...financing, ...more }, lender: null, loanDays: null }).financing;
    expect(sellerLoan({})).toBeUndefined();
    expect(sellerLoan({ amortizationMonths: 60 })).toEqual({ amortizationMonths: "The payments can't be spread over fewer years than the loan runs." });
    expect(sellerLoan({ balloonMonth: 121, rateBps: null })).toEqual({ balloonMonth: "The rest can't be due after the loan has ended.", rateBps: "Enter the interest rate." });
  });

  it("says by how much a text is too long, and counts the way people do", () => {
    expect(problems({ special: "x".repeat(4_000) })).toEqual({});
    expect(problems({ condition: "x".repeat(2_001), special: "x".repeat(5_234) })).toEqual({ condition: { value: "Shorten this by 1 character." }, special: { value: "Shorten this by 1,234 characters." } });
    expect(problems({ vesting: "\u{1F3E1}".repeat(500) })).toEqual({});
    expect(problems({ included: ["x".repeat(121)] })).toEqual({ included: { value: "Keep each thing to 120 characters." } });
    expect(problems({ included: Array.from({ length: 51 }, (_, index) => `Thing ${index}`) })).toEqual({ included: { value: "Name 50 things at most, or put some of them together." } });
  });
});

describe("who sells", () => {
  const letterId = "3f0c1c0e-7a52-4a53-9b51-0a4a6c1f2d11";
  const errors = (fields: object) => {
    const { error } = loiSellerSchema.safeParse({ letterId, ...fields });
    return Object.fromEntries((error?.issues ?? []).map(({ message, path }) => [path.join("."), message]));
  };

  it("needs a name and one way to reach them, or nothing at all", () => {
    expect(errors({ email: "ann@example.test", name: "Ann Seller", phone: "" })).toEqual({});
    expect(errors({ name: "Ann Seller Trust", phone: "(562) 555-0199" })).toEqual({});
    expect(errors({ email: "", name: "  ", phone: "" })).toEqual({});
    expect(errors({ name: "Ann Seller" })).toEqual({ email: "Add an email or a phone number." });
    expect(errors({ email: "ann@", phone: "12" })).toEqual({ email: "This email address is not complete.", name: "Enter your legal name, or the company's.", phone: "This phone number is too short." });
  });
});

describe("the shape of a draft", () => {
  const draft = (terms: unknown) => loiDraftSchema.safeParse({ sequence: 0, terms, version: 0 });

  it("takes a letter however unfinished, and nothing that does not belong into one", () => {
    expect(draft({ ...ready, buyerContact: { ...NO_CONTACT, email: "ell" }, price: null }).success).toBe(true);
    for (const wrong of [{ ...ready, notes: "x" }, { ...ready, price: -1 }, { ...ready, price: 1.5 }, { ...ready, down: { bps: 10_001 } }, { ...ready, special: "x".repeat(20_001) }]) expect(draft(wrong).success).toBe(false);
  });

  it("saves a text that is too long to be sent, so that nothing of it and nothing beside it is lost", () => {
    expect(draft({ ...ready, included: ["x".repeat(200)], special: "x".repeat(4_001) }).success).toBe(true);
  });

  it("takes a rate in eighths of a percent, and none above 50%", () => {
    const rate = (rateBps: number) => draft({ ...ready, financing: { amortizationMonths: 360, balloonMonth: null, interestOnly: false, note: "", rateBps, termMonths: 120, type: "SELLER" } }).success;
    expect([rate(612.5), rate(0), rate(5_000), rate(5_001), rate(612.55)]).toEqual([true, true, true, false, false]);
  });

  it("keeps amounts only for a side that pays, and every item once", () => {
    const parsed = loiTermsSchema.parse({ ...ready, escrow: { buyerCents: 5, payer: "SELLER", sellerCents: 6 }, included: ["Washer", " ", "Washer "] });
    expect([parsed.escrow, parsed.included]).toEqual([paidBy("SELLER", 6), ["Washer"]]);
  });
});
