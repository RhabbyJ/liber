import { describe, expect, it } from "vitest";
import { calculateLoi, cityPart, LOI_CALCULATION_VERSION, moneyFor, moreForLess, readMoney, withOwnCosts, type LoiLineKey, type LoiMoney, type LoiMyMoney } from "./loi-money";
import { OLD_LETTERS } from "./loi-old-letters.fixture";
import { firstTerms, NO_CONTACT, NO_OWN_COSTS, paidBy, readTerms, type LoiTerms } from "./loi-terms";

const cash = (price: number) => firstTerms({ downPayment: null, financing: "CASH", hoaMonthly: null, price });
const loan = (price: number) => firstTerms({ downPayment: null, financing: "CONVENTIONAL", hoaMonthly: null, price });
const agent = { ...NO_CONTACT, license: "" };
/** The cases worked by hand for the audit come from before the county's tax was included: here the parties agreed on none. */
const untaxed = { transferTax: paidBy("NONE") };
const sums = (terms: LoiTerms, own = NO_OWN_COSTS) => { const money = calculateLoi(terms)!; return [money.buyer.cashCents! / 100, withOwnCosts(moneyFor("SELLER", money), own).cashCents! / 100]; };
const line = (terms: LoiTerms, key: LoiLineKey) => { const found = calculateLoi(terms)!.lines.find((one) => one.key === key); return found && [found.basis, found.buyerCents, found.sellerCents]; };

describe("what a letter costs each side", () => {
  it("matches the cases worked by hand", () => {
    expect(sums({ ...cash(1_000_000), ...untaxed })).toEqual([1_004_050, 993_450]);
    expect(sums({ ...loan(1_250_000), ...untaxed, agent, agentFee: { amount: { bps: 250 }, payer: "SELLER" } }, { agent: { bps: 250 }, other: null })).toEqual([254_987.5, 1_179_387.5]);
    expect(sums({ ...loan(950_000), city: "YES", credit: { cents: 1_000_000, note: "" }, title: paidBy("SPLIT"), transferTax: paidBy("SPLIT") })).toEqual([187_710, 932_290]);
  });

  it("includes the county's transfer tax everywhere, and the city's only when somebody said the home is inside", () => {
    expect(sums(cash(1_000_000))).toEqual([1_004_050, 992_350]);
    for (const city of [null, "NO", "UNSURE"] as const) expect(line({ ...cash(1_250_000), city }, "transferTax")).toEqual(["ESTIMATE", 0, 137_500]);
    expect(line({ ...cash(1_250_000), city: "YES" }, "transferTax")).toEqual(["ESTIMATE", 0, 700_000]);
    // Every started $500 counts.
    expect(line(cash(1_000_000.01), "transferTax")).toEqual(["ESTIMATE", 0, 110_055]);
    expect(line({ ...cash(1_000_000), transferTax: paidBy("SELLER", 0) }, "transferTax")).toEqual(["ENTERED", 0, 0]);
  });

  it("takes Measure ULA from the seller, of the whole price, above the city's two steps", () => {
    const ula = (price: number, more: Partial<LoiTerms> = {}) => line({ ...cash(price), city: "YES", transferTax: paidBy("BUYER"), ...more }, "ula");
    expect([ula(5_400_000), ula(5_400_001), ula(10_899_999), ula(10_900_000)]).toEqual([undefined, ["ESTIMATE", 0, 21_600_004], ["ESTIMATE", 0, 43_599_996], ["ESTIMATE", 0, 59_950_000]]);
    expect(ula(6_000_000, { city: "NO" })).toBeUndefined();
    expect(ula(6_000_000, { city: "NO", ulaCents: 5_000 })).toEqual(["ENTERED", 0, 5_000]);
  });

  it("finds the lower price that leaves a seller more, right below a step of Measure ULA", () => {
    const at = (price: number, more: Partial<LoiTerms> = {}, own = NO_OWN_COSTS) => { const found = moreForLess({ ...cash(price), city: "YES", ...more }, own); return found && [found.priceCents / 100, found.cashCents]; };
    const kept = (price: number) => calculateLoi({ ...cash(price), city: "YES" })!.seller.cashCents;
    expect([at(5_400_000), at(5_400_001), at(5_600_000), at(5_700_000)]).toEqual([null, [5_400_000, kept(5_400_000)], [5_400_000, kept(5_400_000)], null]);
    // From the second step on the price just below it is better than the one below the first.
    expect([at(10_900_000), at(11_000_000), at(11_200_000)]).toEqual([[10_899_999, kept(10_899_999)], [10_899_999, kept(10_899_999)], null]);
    // Nobody knows whether it applies, or somebody knows better.
    for (const more of [{ city: "NO" }, { city: "UNSURE" }, { city: null }, { ulaCents: 0 }, { price: null }] as const) expect(at(5_600_000, more)).toBeNull();
    // A share of the price that goes to the seller's own agent moves the point from which the higher price is better.
    expect([at(5_635_000), at(5_635_000, {}, { agent: { bps: 500 }, other: null })]).toEqual([null, [5_400_000, kept(5_400_000)! - 27_000_000]]);
  });

  it("gives the seller what the buyer pays for things that stay", () => {
    const at = (itemsCharge: LoiTerms["itemsCharge"]): LoiTerms => ({ ...cash(1_000_000), included: ["Sofa"], itemsCharge });
    const [buyer, seller] = sums(at(null));
    expect(sums(at(paidBy("BUYER", 1_500_000)))).toEqual([buyer! + 15_000, seller! + 15_000]);
    expect([line(at(paidBy("BUYER")), "itemsCharge"), line(at(paidBy("BUYER", 0)), "itemsCharge")]).toEqual([["UNKNOWN", null, null], ["ENTERED", 0, 0]]);
    // As old letters could say it.
    expect(line(at(paidBy("SELLER", 5_000)), "itemsCharge")).toEqual(["ENTERED", 0, 5_000]);
  });

  it("gives the odd cent of a split to the buyer and lets a quote replace the estimate", () => {
    expect(line({ ...cash(1_000_002), title: paidBy("SPLIT") }, "title")).toEqual(["ESTIMATE", 125_001, 125_000]);
    expect(line({ ...cash(1_000_000), escrow: { buyerCents: 150_000, payer: "SPLIT", sellerCents: null } }, "escrow")).toEqual(["ESTIMATE", 150_000, 205_000]);
  });

  it("keeps an unknown cost out of the totals and says that they are incomplete for whoever may pay it", () => {
    const known = { ...cash(1_000_000), retrofit: paidBy("SELLER", 50_000) };
    expect([calculateLoi(known)!.buyer.complete, calculateLoi(known)!.seller.complete]).toEqual([true, true]);
    const open = calculateLoi({ ...known, hoaTransfer: paidBy("BUYER") })!;
    expect([open.buyer.complete, open.seller.complete, open.buyer.costsCents]).toEqual([false, true, 405_000]);
    expect(line({ ...known, hoaTransfer: paidBy(null) }, "hoaTransfer")).toEqual(["UNKNOWN", null, null]);
  });

  it("counts a deposit once, a credit for both, and rent paid at closing for both", () => {
    const money = calculateLoi({ ...cash(1_000_000), credit: { cents: 500_000, note: "" }, possession: { cents: 300_000, days: 14, paid: "ESCROW", type: "RENT_BACK" } })!;
    expect([money.depositCents, money.buyer.cashCents, money.seller.cashCents]).toEqual([3_000_000, 100_405_000 - 800_000, 99_235_000 - 800_000]);
    const monthly = calculateLoi({ ...cash(1_000_000), possession: { cents: 300_000, days: 60, paid: "MONTHLY", type: "RENT_BACK" } })!;
    expect([monthly.monthlyRentCents, monthly.rentBackCents, monthly.buyer.cashCents]).toEqual([300_000, 0, 100_405_000]);
  });

  it("takes what the seller lends out of their cash", () => {
    const financing = { amortizationMonths: 360, balloonMonth: null, interestOnly: false, note: "", rateBps: 600, termMonths: 120, type: "SELLER" as const };
    const money = calculateLoi({ ...cash(1_000_000), down: { bps: 2_500 }, financing })!;
    expect([money.loanCents, money.buyer.cashCents, money.seller.cashCents]).toEqual([75_000_000, 25_405_000, 99_235_000 - 75_000_000]);
  });

  it("splits a warranty in half, or the way it was agreed", () => {
    const warranty = { ...paidBy("SPLIT"), company: "", extras: "", maximumCents: 60_001, note: "" };
    expect(line({ ...cash(1_000_000), warranty }, "warranty")).toEqual(["ENTERED", 30_001, 30_000]);
    expect(line({ ...cash(1_000_000), warranty: { ...warranty, buyerCents: 10_000, sellerCents: 50_001 } }, "warranty")).toEqual(["ENTERED", 10_000, 50_001]);
    expect(line({ ...cash(1_000_000), warranty: { ...warranty, payer: "BUYER" } }, "warranty")).toEqual(["ENTERED", 60_001, 0]);
  });

  it("goes below zero when the costs eat the price, and is nothing without a price", () => {
    expect(calculateLoi({ ...cash(1_000), credit: { cents: 200_000, note: "" } })!.seller.cashCents).toBeLessThan(0);
    expect(calculateLoi({ ...cash(1_000), price: null })).toBeNull();
  });

  it("makes up no sum while nobody has said what is paid down, and never more than the price", () => {
    expect(calculateLoi({ ...loan(1_000_000), down: null })).toBeNull();
    expect(calculateLoi({ ...loan(1_000_000), down: { cents: 0 } })).toMatchObject({ downCents: 0, loanCents: 100_000_000 });
    expect(calculateLoi({ ...loan(1_000_000), down: { cents: 230_000_000 } })).toMatchObject({ downCents: 100_000_000, loanCents: 0 });
  });

  it("knows what the city would add while nobody knows whether the home is inside", () => {
    const unsure = { ...cash(5_600_000), city: "UNSURE" as const };
    // The city's $4.50 for every $1,000, and Measure ULA with 4% of everything.
    expect(cityPart("SELLER", unsure)).toEqual({ cents: 2_520_000 + 22_400_000, keys: ["transferTax", "ula"] });
    expect(cityPart("SELLER", { ...unsure, city: null, price: 100_000_000 })).toEqual({ cents: 450_000, keys: ["transferTax"] });
    expect(cityPart("BUYER", unsure)).toBeNull();
    expect(cityPart("BUYER", { ...unsure, transferTax: paidBy("BUYER") })).toEqual({ cents: 2_520_000, keys: ["transferTax"] });
    // What somebody has a quote for is known already.
    expect(cityPart("SELLER", { ...unsure, transferTax: paidBy("SELLER", 1), ulaCents: 1 })).toBeNull();
    for (const city of ["NO", "YES"] as const) expect(cityPart("SELLER", { ...unsure, city })).toBeNull();
    // With the rates of another year there is no telling how much, and before version 8 nobody could be unsure.
    expect([cityPart("SELLER", unsure, LOI_CALCULATION_VERSION + 1), cityPart("SELLER", unsure, 7)]).toEqual([{ cents: null, keys: ["transferTax", "ula"] }, null]);
  });
});

describe("results from before", () => {
  it.each([[3, 100_250_000, 94_770_000], [5, 100_205_000, 97_235_000], [7, 100_405_000, 96_845_000]] as const)("shows version %i as it was stored, in lines that add up", (version, buyer, seller) => {
    const { summary, terms } = OLD_LETTERS[version];
    const money = readMoney(summary, readTerms(terms));
    expect([money.calculationVersion, money.buyer.cashCents, money.seller.cashCents]).toEqual([version, buyer, seller]);
    expect(money.lines.reduce((sum, { buyerCents }) => sum + (buyerCents ?? 0), 0)).toBe(money.buyer.costsCents);
    expect(money.lines.reduce((sum, { sellerCents }) => sum + (sellerCents ?? 0), 0)).toBe(money.seller.costsCents);
  });

  it("makes up no totals for version 1, which had none", () => {
    const money = readMoney(OLD_LETTERS[1].summary, readTerms(OLD_LETTERS[1].terms));
    expect(money).toMatchObject({ buyer: { cashCents: null }, creditCents: 500_000, depositCents: 2_000_000, downCents: 25_000_000, lines: [], loanCents: 75_000_000, seller: { cashCents: null } });
  });

  it("gives back a result of today as it was stored", () => {
    const money = calculateLoi(cash(1_000_000))!;
    expect(readMoney(JSON.parse(JSON.stringify(money)), cash(1_000_000))).toEqual(money);
  });

  it.each([3, 5, 7] as const)("comes to the same with what each side had noted in it, now that this is kept with the home (version %i)", (version) => {
    const { own, summary, terms } = OLD_LETTERS[version];
    for (const role of ["BUYER", "SELLER"] as const) {
      const money = moneyFor(role, readMoney(summary, readTerms(terms)));
      expect(withOwnCosts(money, own[role] ?? NO_OWN_COSTS)).toMatchObject({ cashCents: money.cashCents, costsCents: money.costsCents });
    }
  });
});

describe("one side's money", () => {
  const money = calculateLoi({ ...loan(1_000_000), agent, agentFee: { amount: { bps: 250 }, payer: "SELLER" } })!;
  const [buyer, seller] = [moneyFor("BUYER", money), moneyFor("SELLER", money)];
  /** What is usual for a home of this price. */
  const USUAL = 200_000;

  it("has nothing from which the other side's own costs could be worked out", () => {
    // As results were stored that still had them inside.
    const { costsCents, cashCents } = money.seller;
    const stored: LoiMoney = {
      ...money, lines: [...money.lines, { basis: "ENTERED", buyerCents: 0, key: "sellerAgent", sellerCents: 1_230_000 }],
      seller: { cashCents: cashCents! - 1_230_000, complete: false, costsCents: costsCents! + 1_230_000 },
    };
    const theirs = moneyFor("BUYER", stored);
    expect(theirs).toEqual(buyer);
    expect([theirs.cashCents, theirs.lines.map(({ key }) => key), theirs.theirs]).toEqual([money.buyer.cashCents, ["escrow", "buyerOther"], ["title", "transferTax", "buyerAgent", "retrofit"]]);
    expect(JSON.stringify(theirs)).not.toMatch(new RegExp(`seller|1230000|${stored.seller.cashCents}|${stored.seller.costsCents}`));
    expect(JSON.stringify(seller)).not.toContain("buyerOther");
  });

  it("counts what somebody notes for themselves on top of a finished result, and goes back to the estimate", () => {
    const noted = withOwnCosts(seller, { agent: { bps: 123 }, other: 77_700 });
    expect([noted.cashCents, noted.costsCents]).toEqual([seller.cashCents! - 1_230_000 - 77_700 + USUAL, seller.costsCents! + 1_230_000 + 77_700 - USUAL]);
    expect(noted.lines.slice(-2)).toEqual([{ basis: "ENTERED", cents: 1_230_000, key: "sellerAgent" }, { basis: "ENTERED", cents: 77_700, key: "sellerOther" }]);
    // The newest counts, and nothing noted is the estimate again.
    expect(withOwnCosts(noted, { agent: { cents: 5 }, other: 77_700 }).cashCents).toBe(noted.cashCents! + 1_230_000 - 5);
    expect(withOwnCosts(noted, NO_OWN_COSTS)).toEqual(seller);
    expect(withOwnCosts(buyer, { agent: null, other: 0 })).toMatchObject({ cashCents: buyer.cashCents! - USUAL, costsCents: buyer.costsCents! - USUAL });
  });

  it("leaves an old result as it was where it can't tell one's own costs apart", () => {
    const old = moneyFor("SELLER", readMoney(OLD_LETTERS[3].summary, readTerms(OLD_LETTERS[3].terms)));
    expect(withOwnCosts(old, { ...OLD_LETTERS[3].own.SELLER, other: 1 })).toMatchObject({ cashCents: old.cashCents, costsCents: old.costsCents });
    // What was estimated then is not estimated again.
    const then: LoiMyMoney = { ...seller, cashCents: 5, lines: [{ basis: "ESTIMATE", cents: 123, key: "sellerOther" }] };
    expect(withOwnCosts(then, NO_OWN_COSTS)).toEqual(then);
    const first = moneyFor("SELLER", readMoney(OLD_LETTERS[1].summary, readTerms(OLD_LETTERS[1].terms)));
    expect(withOwnCosts(first, { agent: { bps: 250 }, other: 1 })).toBe(first);
  });
});
