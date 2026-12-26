import { changedKeys, checkTerms, firstTerms, NO_CONTACT, withFinancing, withPrice, type LoiKey, type LoiTerms } from "@liber/validators/src/loi-terms";
import { describe, expect, it } from "vitest";
import { LOI_KEYS, mayChange } from "./fields";
import { carriedOver, changesOf, partsToWrite, problemsOf, proposalOf, undone } from "./proposal";

const first = firstTerms({ downPayment: 230_000, financing: "CONVENTIONAL", hoaMonthly: null, price: 1_150_000 });
const base: LoiTerms = { ...first, buyerContact: { ...NO_CONTACT, email: "ella@example.com" }, buyerName: "Ella Estes", city: "NO", lender: { ...NO_CONTACT, company: "Sample Bank", phone: "310 555 0100" } };
const lent = withFinancing(base, { amortizationMonths: 360, balloonMonth: null, interestOnly: false, note: "", rateBps: 600, termMonths: 120, type: "SELLER" });
const agent = { ...NO_CONTACT, license: "", name: "Ana Diaz" };

describe("a counter", () => {
  it("changes only what is this side's to change, whatever is asked for", () => {
    const wanted: LoiTerms = {
      ...base, agent, buyerName: "Somebody Else", death: { answer: "NO", fromSeller: false }, deposit: { cents: 1 }, down: { cents: 1 }, financing: { type: "CASH" }, lender: null,
      price: 120_000_000, titleCompany: { ...NO_CONTACT, company: "First Title" },
    };
    const seller = proposalOf(base, wanted, "SELLER");
    expect(changedKeys(base, seller).sort()).toEqual(["death", "price"]);
    // The down payment follows the price, so the buyer's loan stays the same share. Nobody has changed it, though.
    expect(seller).toMatchObject({ death: { answer: "NO", fromSeller: true }, down: { cents: 24_000_000 } });
    expect(changesOf(base, seller)).toEqual(["price", "death"]);
    const buyer = proposalOf(base, wanted, "BUYER");
    expect(buyer).toMatchObject({ buyerName: "Somebody Else", death: null, deposit: { bps: 300 }, down: null, financing: { type: "CASH" } });
  });

  it("leaves a sum the buyer puts down as it is when they name another price", () => {
    const higher = proposalOf(base, { ...base, price: 120_000_000 }, "BUYER");
    expect(higher.down).toEqual({ cents: 23_000_000 });
    expect(changesOf(base, higher)).toEqual(["price"]);
  });

  it("keeps nothing of a price that was only half typed: $1.2 on the way to $1.2M", () => {
    for (const [before, role] of [[base, "BUYER"], [base, "SELLER"], [lent, "BUYER"], [lent, "SELLER"]] as const) {
      const halfway = proposalOf(before, { ...before, price: 120 }, role);
      expect(proposalOf(before, { ...halfway, price: 120_000_000 }, role), role).toEqual(proposalOf(before, { ...before, price: 120_000_000 }, role));
    }
  });

  it("lets both sides talk about a loan the seller gives, though not a seller choose how the buyer pays", () => {
    expect(proposalOf(lent, { ...lent, down: { bps: 3_000 }, financing: { ...lent.financing, rateBps: 700 } as LoiTerms["financing"] }, "SELLER")).toMatchObject({ down: { bps: 3_000 }, financing: { rateBps: 700 } });
    expect(proposalOf(lent, { ...lent, down: null, financing: { type: "CASH" } }, "SELLER").financing).toEqual(lent.financing);
  });

  it("asks a seller for nothing only the buyer can put right", () => {
    const broken = { ...base, buyerName: "", closingDays: null };
    expect(Object.keys(checkTerms(broken)).sort()).toEqual(["buyerName", "closingDays"]);
    expect(Object.keys(problemsOf(broken, broken, "SELLER"))).toEqual(["closingDays"]);
  });

  it("stands on a newer version with one's own changes, and keeps what the other person did since", () => {
    const draft = { ...base, closingDays: 45, special: "Keys at noon." };
    const newer = { ...withPrice(base, 118_000_000), inspectionDays: 7 };
    expect(carriedOver({ base, draft, newer, role: "SELLER" })).toEqual({ ...newer, closingDays: 45, special: "Keys at noon." });
  });

  it("takes along what a buyer has typed as their down payment, also when it is the same share as before", () => {
    const draft = { ...base, down: { cents: 24_000_000 }, price: 120_000_000 };
    expect(carriedOver({ base, draft, newer: { ...base, closingDays: 60 }, role: "BUYER" })).toEqual({ ...draft, closingDays: 60 });
    // A seller's own price takes the buyer's share along on the newer version too.
    expect(carriedOver({ base, draft: { ...base, price: 120_000_000 }, newer: { ...base, down: { cents: 34_500_000 } }, role: "SELLER" }).down).toEqual({ cents: 36_000_000 });
  });

  it("drops a line that somebody has emptied", () => {
    const before = { ...base, credit: { cents: 100, note: "Roof" }, escrowCompany: { ...NO_CONTACT, company: "Bay" } };
    const { credit, escrowCompany, titleCompany } = proposalOf(before, { ...before, credit: { cents: null, note: " " }, escrowCompany: NO_CONTACT, titleCompany: NO_CONTACT }, "BUYER");
    expect([credit, escrowCompany, titleCompany]).toEqual([null, null, null]);
  });
});


describe("taking a change back", () => {
  it("takes back what came along with it, and nothing somebody changed on purpose", () => {
    const cash = { ...withFinancing(base, { type: "CASH" }), closingDays: 14 };
    expect(undone(base, cash, "financing")).toEqual({ ...base, closingDays: 14 });
    expect(undone(base, { ...base, agent, agentFee: { amount: { bps: 250 }, payer: "BUYER" } }, "agent")).toEqual(base);
  });

  it("takes back one line, whatever else has changed since it was opened", () => {
    const since = { ...base, city: "YES", closingDays: 45, price: 99_000_000, title: { ...base.title, payer: "SELLER" } } as const satisfies LoiTerms;
    expect(undone(base, since, "closingDays")).toEqual({ ...since, closingDays: base.closingDays });
    expect(undone(base, withFinancing(since, { type: "CASH" }), "financing")).toEqual(since);
  });
});

describe("a letter while somebody writes it", () => {
  const written = (before: LoiTerms | null, terms: LoiTerms, role: "BUYER" | "SELLER") => partsToWrite(before, terms, role).flatMap(({ more, rows }) => [...rows.map(({ key }) => key), ...more]);

  it("has a way to every line one may change, once", () => {
    const everything: LoiTerms = { ...base, agent, city: "YES", included: ["Refrigerator"] };
    for (const role of ["BUYER", "SELLER"] as const) {
      const lines = written(everything, everything, role);
      expect(new Set(lines).size).toBe(lines.length);
      // Fees of an HOA the home does not have get one way in.
      const missing = LOI_KEYS.filter((key) => !lines.includes(key) && mayChange(key, role, everything));
      expect(missing).toEqual(["hoaCertificate", "hoaTransfer"]);
    }
    expect(written(everything, { ...everything, hoaDocuments: { ...base.hoaDocuments, payer: "SELLER" } }, "SELLER")).toEqual(expect.arrayContaining(["hoaCertificate", "hoaTransfer"] satisfies LoiKey[]));
  });

  it("shows in its place what is still missing", () => {
    const parts = partsToWrite(null, first, "BUYER");
    expect(parts.flatMap(({ rows }) => rows).filter(({ value }) => !value).map(({ key }) => key)).toEqual(["lender", "city", "buyerName", "buyerContact"]);
    expect(parts.find(({ key }) => key === "money")).toMatchObject({ more: ["credit"], title: "Price and money" });
  });
});
