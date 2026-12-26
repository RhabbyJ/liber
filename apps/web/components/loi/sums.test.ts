import { calculateLoi, LOI_CALCULATION_VERSION, moneyFor, readMoney, withOwnCosts, type LoiLineKey } from "@liber/validators/src/loi-money";
import { OLD_LETTERS } from "@liber/validators/src/loi-old-letters.fixture";
import { firstTerms, NO_CONTACT, NO_OWN_COSTS, paidBy, readTerms, type LoiRole, type LoiTerms } from "@liber/validators/src/loi-terms";
import { describe, expect, it } from "vitest";
import { wholeDollars } from "./fields";
import { differenceOf, signed, sumsNow, sumsOf, type Sums } from "./sums";

const TERMS: LoiTerms = {
  ...firstTerms({ downPayment: null, financing: "CONVENTIONAL", hoaMonthly: 350, price: 1_250_000 }),
  agent: { ...NO_CONTACT, license: "", name: "Ana Diaz" }, agentFee: { amount: { bps: 250 }, payer: "SELLER" }, city: "NO", credit: { cents: 1_000_000, note: "Roof" },
  possession: { cents: 300_000, days: 14, paid: "ESCROW", type: "RENT_BACK" }, title: paidBy("SPLIT", 312_501),
};
const OWN = { BUYER: { agent: null, other: 1_234_501 }, SELLER: { agent: { bps: 200 }, other: null } };
/** Nothing in it is unknown, and at this price nothing has cents. */
const PLAIN: LoiTerms = { ...firstTerms({ downPayment: null, financing: "CASH", hoaMonthly: null, price: 1_200_000 }), city: "NO", retrofit: paidBy("NONE") };
const sums = (role: LoiRole, terms = TERMS, own = NO_OWN_COSTS) => sumsNow(role, terms, "Evan", own)!;
const oldSums = (role: LoiRole, { summary, terms }: { summary: unknown; terms: unknown }) => sumsOf(role, moneyFor(role, readMoney(summary, readTerms(terms))), readTerms(terms), "Evan");
const added = ({ lines }: Sums) => lines.reduce((total, { cents }) => total + (cents ?? 0), 0);
const line = ({ lines }: Sums, key: LoiLineKey) => lines.find((one) => one.key === key)!;
const FROM_THE_SELLER = { amortizationMonths: 360, balloonMonth: null, interestOnly: false, note: "", rateBps: 600, termMonths: 120, type: "SELLER" } as const;
const LOANS: LoiTerms[] = [
  { ...TERMS, down: null, financing: { type: "CASH" }, lender: null, loanDays: null },
  { ...TERMS, city: "YES", financing: FROM_THE_SELLER, lender: null },
];

describe("how a sum comes about", () => {
  it("has lines that come to exactly the total, for both sides and every way of paying", () => {
    // Prices on which nearly every line has cents.
    const prices = [125_000_000, 109_657_800, 98_765_400, 543_210_100, 7_777_700];
    for (const terms of [TERMS, ...LOANS].flatMap((one) => prices.map((price) => ({ ...one, down: one.down && { bps: 2_000 }, price })))) {
      for (const role of ["BUYER", "SELLER"] as const) {
        const exact = withOwnCosts(moneyFor(role, calculateLoi(terms)!), OWN[role]);
        const shown = sums(role, terms, OWN[role]);
        expect(added(shown)).toBe(shown.total);
        expect(Math.abs(shown.total! - exact.cashCents!)).toBeLessThanOrEqual(50);
        for (const { cents, key } of shown.lines) {
          expect((cents ?? 0) % 100).toBeCloseTo(0);
          const cost = exact.lines.find((one) => one.key === key);
          if (cost?.cents) expect(Math.abs(Math.abs(cents!) - cost.cents)).toBeLessThan(100);
        }
        // The letter names this one as well, and it reads the same there.
        if (role === "BUYER" && terms.down) expect(shown.lines[0]).toMatchObject({ cents: wholeDollars(exact.downCents), key: "down" });
      }
    }
    for (const letter of [OLD_LETTERS[3], OLD_LETTERS[5], OLD_LETTERS[7]]) {
      for (const role of ["BUYER", "SELLER"] as const) {
        const old = oldSums(role, letter);
        expect(added(old)).toBe(old.total);
        expect(old.notes.at(-1)).toMatch(/rates of the time/);
      }
    }
  });

  it("tells a buyer what is due when, what is still unknown, and what the other person pays", () => {
    const { after, complete, lines, notes } = sums("BUYER", TERMS, OWN.BUYER);
    expect(after).toEqual(["$37,500 of it is the deposit. $215,895 is due at closing."]);
    expect(lines.map(({ key }) => key)).toEqual(["down", "escrow", "title", "hoaCertificate", "hoaTransfer", "buyerOther", "credit", "rent"]);
    expect(lines.find(({ key }) => key === "hoaTransfer")).toMatchObject({ cents: null, note: "Nobody knows the amount yet" });
    expect(complete).toBe(false);
    expect(notes.slice(0, 2)).toEqual(["Not counted yet: HOA certificate and HOA transfer fee.", "Evan pays: transfer tax, buyer's agent commission, required safety fixes and HOA documents."]);
    expect([sums("BUYER", PLAIN).complete, sums("SELLER", PLAIN).complete]).toEqual([true, true]);
  });

  it("says that other cities may tax the sale as well, to whoever would pay it", () => {
    const says = (role: LoiRole, more: Partial<LoiTerms> = {}) => sums(role, { ...TERMS, ...more }).notes.some((note) => note.includes("Culver City"));
    expect([says("SELLER"), says("BUYER"), says("BUYER", { transferTax: paidBy("SPLIT") })]).toEqual([true, false, true]);
    expect([says("SELLER", { city: "YES" }), says("SELLER", { transferTax: paidBy("SELLER", 500_000) }), says("SELLER", { transferTax: paidBy("NONE") })]).toEqual([false, false, false]);
  });

  it("shows a charge for what stays as money the seller gets", () => {
    const charged = { ...PLAIN, included: ["Sofa"], itemsCharge: paidBy("BUYER", 1_500_000) };
    expect([line(sums("BUYER", charged), "itemsCharge").cents, line(sums("SELLER", charged), "itemsCharge").cents]).toEqual([1_500_000, 1_500_000]);
    expect([sums("BUYER", charged).total! - sums("BUYER", PLAIN).total!, sums("SELLER", charged).total! - sums("SELLER", PLAIN).total!]).toEqual([1_500_000, 1_500_000]);
  });

  it("says where a cost comes from that its reader has noted for themselves", () => {
    const [agent, other] = [line(sums("SELLER", TERMS, OWN.SELLER), "sellerAgent"), line(sums("BUYER", TERMS, OWN.BUYER), "buyerOther")];
    expect([agent, other]).toMatchObject([{ cents: -2_500_000, note: "What you noted for this home" }, { cents: 1_234_500, note: "What you noted for this home" }]);
    expect([line(sums("SELLER"), "sellerAgent"), line(sums("BUYER"), "buyerOther").note]).toEqual([undefined, expect.stringMatching(/^Estimate/)]);
  });

  it("says that the deposit comes first and partly back when less than that is needed", () => {
    const nothingDown: LoiTerms = { ...PLAIN, down: { bps: 0 }, financing: { loan: "VA", note: "", type: "LOAN" }, lender: NO_CONTACT };
    expect(sums("BUYER", nothingDown)).toMatchObject({ after: ["You pay the deposit of $36,000 first. $31,200 of it comes back at closing."], total: 480_000 });
    // With a large credit the buyer gets back more than they paid.
    expect(sums("BUYER", { ...nothingDown, credit: { cents: 2_000_000, note: "" } })).toMatchObject({ after: ["You pay the deposit of $36,000 first. $51,200 comes back at closing."], total: -1_520_000 });
  });

  it("takes from a seller what they lend, and says that it comes back", () => {
    const lent = sums("SELLER", LOANS[1]);
    expect(lent.lines[1]).toMatchObject({ cents: -100_000_000, label: "Loan you give Evan" });
    expect(lent.beside).toEqual(["and $1,000,000 that Evan pays back"]);
    expect(sums("BUYER", LOANS[1]).beside).toEqual([]);
  });

  it("names the taxes of the City of Los Angeles with their amount while nobody knows whether the home is in it", () => {
    const at = (city: LoiTerms["city"], more: Partial<LoiTerms> = {}) => ({ ...PLAIN, ...more, city, price: 560_000_000 });
    for (const city of [null, "UNSURE"] as const) {
      const [inside, unsure, outside] = [sums("SELLER", at("YES")), sums("SELLER", at(city)), sums("SELLER", at("NO"))];
      expect([unsure.total, inside.total]).toEqual([outside.total, outside.total! - 24_920_000]);
      expect(unsure).toMatchObject({ beside: [`or ${signed(inside.total!)} if the home is in the City of Los Angeles`], complete: false });
      expect(unsure.notes[0]).toBe("Not counted yet: the city's transfer tax and Measure ULA, $249,200 if the home is in the City of Los Angeles.");
      expect([inside, outside].map(({ beside, complete }) => [beside.filter((words) => words.startsWith("or ")), complete])).toEqual([[[], true], [[], true]]);
    }
    // A buyer who pays the transfer tax needs more then. One who does not is asked nothing.
    const paying = { retrofit: paidBy("BUYER"), transferTax: paidBy("BUYER") };
    expect(sums("BUYER", at("UNSURE", paying))).toMatchObject({
      beside: [`or ${signed(sums("BUYER", at("YES", paying)).total!)} if the home is in the City of Los Angeles`],
      notes: expect.arrayContaining(["Also not counted: the city's transfer tax, $25,200 if the home is in the City of Los Angeles."]),
    });
    expect(sums("BUYER", at("UNSURE"))).toMatchObject({ beside: [], complete: true });
    expect(sums("BUYER", at("YES")).notes[0]).toBe("Evan pays: title insurance, transfer tax and Measure ULA.");
  });

  it("explains an estimate with the very numbers it is worked out from, whoever pays", () => {
    const PRICE = 1_200_000;
    const why = (key: LoiLineKey, terms: Partial<LoiTerms> = {}, price = PRICE, role: LoiRole = "SELLER") => {
      const { cents, note } = line(sums(role, { ...PLAIN, ...terms, price: price * 100 }), key);
      return { dollars: Math.abs(cents!) / 100, note: note!, said: [...note!.matchAll(/[\d,.]*\d/g)].map(([number]) => Number(number.replaceAll(",", ""))) };
    };
    for (const payer of ["SELLER", "SPLIT"] as const) {
      const half = payer === "SPLIT" ? 0.5 : 1;
      const escrow = why("escrow", { escrow: paidBy(payer) });
      const [base, more, thousand] = escrow.said;
      expect([escrow.dollars, escrow.note.endsWith("for both sides")]).toEqual([base! + (more! * PRICE) / thousand!, payer === "SELLER"]);
      const title = why("title", { title: paidBy(payer) });
      expect([title.dollars, title.note.includes("half of")]).toEqual([(PRICE * title.said[0]! * half) / 100, payer === "SPLIT"]);
      for (const city of ["NO", "YES"] as const) {
        const { dollars, note, said: [tax, unit] } = why("transferTax", { city, transferTax: paidBy(payer) });
        expect(dollars).toBeCloseTo((PRICE / unit!) * tax! * half, 2);
        expect([note.includes("half of"), /to the county( and the city)?$/.exec(note)?.[1]]).toEqual([payer === "SPLIT", city === "YES" ? " and the city" : undefined]);
      }
    }
    const other = why("sellerOther");
    expect(other.dollars).toBe((PRICE * other.said[0]!) / 100);
    const [low, above, high, from] = why("ula", { city: "YES" }, 6_000_000).said;
    expect(why("ula", { city: "YES" }, above! * 1_000_000 + 1_000).dollars).toBe(((above! * 1_000_000 + 1_000) * low!) / 100);
    expect(why("ula", { city: "YES" }, from! * 1_000_000).dollars).toBe((from! * 1_000_000 * high!) / 100);
  });

  it("does not call one's own quote an estimate because the other side has none", () => {
    const quoted = { ...PLAIN, escrow: { buyerCents: 150_000, payer: "SPLIT", sellerCents: null } } as const;
    expect([line(sums("BUYER", quoted), "escrow"), line(sums("SELLER", quoted), "escrow")]).toMatchObject([{ cents: 150_000, note: undefined }, { cents: -240_000, note: expect.stringMatching(/^Estimate: \$300 and/) }]);
  });

  it("does not explain what was worked out with other rates by those of today", () => {
    const { lines, notes } = sumsOf("SELLER", { ...moneyFor("SELLER", calculateLoi(TERMS)!), calculationVersion: LOI_CALCULATION_VERSION + 1 }, TERMS, "Evan");
    expect(lines.find(({ key }) => key === "transferTax")!.note).toBe("Estimate");
    expect(notes.at(-1)).toMatch(/rates of the time/);
  });

  it("makes up nothing for the first letters, and says when an old result left something out", () => {
    expect(oldSums("BUYER", OLD_LETTERS[1])).toMatchObject({ complete: false, lines: [], total: null });
    expect(oldSums("SELLER", OLD_LETTERS[3])).toMatchObject({ complete: false, notes: expect.arrayContaining(["Some costs were not known then and are left out."]) });
  });
});

describe("a sum while somebody writes", () => {
  it("tells a seller the price below a step of Measure ULA that leaves them more", () => {
    const at = (price: number, more: Partial<LoiTerms> = {}) => ({ ...PLAIN, city: "YES", ...more, price: price * 100 }) as LoiTerms;
    const says = (terms: LoiTerms, role: LoiRole = "SELLER") => sums(role, terms).beside.filter((words) => words.startsWith("At "));
    expect(says(at(5_600_000))).toEqual([`At $5,400,000 you would keep ${signed(sums("SELLER", at(5_400_000)).total!)}.`]);
    expect(says(at(10_900_000))).toEqual([`At $10,899,999 you would keep ${signed(sums("SELLER", at(10_899_999)).total!)}.`]);
    // Below the step, where the higher price is worth it, without the city, with a quote, and for a buyer.
    expect([at(5_400_000), at(5_700_000), at(5_600_000, { city: "UNSURE" }), at(5_600_000, { ulaCents: 100 })].flatMap((terms) => says(terms))).toEqual([]);
    expect(says(at(5_600_000), "BUYER")).toEqual([]);
    // Both sums with what they pay their own agent.
    expect(sums("SELLER", at(5_600_000), OWN.SELLER).beside).toEqual([`At $5,400,000 you would keep ${signed(sums("SELLER", at(5_400_000), OWN.SELLER).total!)}.`]);
  });

  it("is missing without a price, or a down payment for a loan", () => {
    expect([sums("BUYER", { ...TERMS, price: null }), sums("SELLER", { ...TERMS, down: null })]).toEqual([null, null]);
  });
});

describe("what a change is worth", () => {
  const at = (total: number | null, basis = "8"): Sums => ({ ...sums("BUYER"), basis, total });

  it("is said in the numbers people saw", () => {
    expect([[100, 100], [null, 5], [100_000, 500_100], [500_000, 100_000]].map(([before, after]) => differenceOf(at(before!), at(after!)))).toEqual([null, null, "$4,001 more", "$4,000 less"]);
    expect(differenceOf(null, at(1))).toBeNull();
  });

  it("is not said when the two sums leave out different things, or come from other rates", () => {
    const quoted = { ...TERMS, hoaTransfer: paidBy("SPLIT", 80_000) };
    expect(differenceOf(sums("BUYER"), sums("BUYER", quoted))).toBeNull();
    expect(differenceOf(sums("SELLER", { ...PLAIN, city: "UNSURE" }), sums("SELLER", { ...PLAIN, city: "YES" }))).toBeNull();
    expect(differenceOf(oldSums("SELLER", OLD_LETTERS[7]), sums("SELLER"))).toBeNull();
    expect(differenceOf(sums("SELLER", PLAIN), sums("SELLER", { ...PLAIN, credit: { cents: 500_000, note: "" } }))).toBe("$5,000 less");
  });
});
