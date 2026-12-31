import { centsOf, roundedShare, withPrice, type LoiCost, type LoiOwnCosts, type LoiRole, type LoiTerms } from "./loi-terms";

/**
 * What a letter costs each side, line by line, in whole cents. The one calculation behind the editor, the review, the
 * stored result and the PDF. A stored result is never worked out again: when a rule here changes, raise the version.
 */
export const LOI_CALCULATION_VERSION = 9;

export type LoiLineKey =
  | "buyerAgent" | "buyerOther" | "escrow" | "hoaCertificate" | "hoaDocuments" | "hoaTransfer" | "itemsCharge" | "retrofit"
  /** Costs an older calculation only stored as one sum. */
  | "rest"
  | "sellerAgent" | "sellerOther" | "title" | "transferTax" | "ula" | "warranty";

/** `basis`: an amount somebody entered, an estimate by a usual rate, or unknown and left out of the totals. Below zero it is money this side gets. */
export type LoiLine = { basis: "ENTERED" | "ESTIMATE" | "UNKNOWN"; buyerCents: number | null; key: LoiLineKey; sellerCents: number | null };
/** The buyer's cash is everything they bring, the deposit included; the seller's is what is left before paying off a loan. */
export type LoiSide = { cashCents: number | null; complete: boolean; costsCents: number | null };

export type LoiMoney = {
  buyer: LoiSide;
  calculationVersion: number;
  creditCents: number;
  depositCents: number;
  downCents: number;
  lines: LoiLine[];
  loanCents: number;
  /** Rent that is paid monthly after the closing, so it is in no total. */
  monthlyRentCents: number;
  priceCents: number;
  /** Rent the seller pays the buyer in one sum at the closing. */
  rentBackCents: number;
  seller: LoiSide;
};

/**
 * What things usually cost, in cents and in hundredths of a percent. The pages word their estimates from these numbers.
 * The City of Los Angeles changes the steps of Measure ULA every July (finance.lacity.gov, lavote.gov): these are for July
 * 2026 to June 2027. What to do then is in docs/sections/loi-negotiation.md.
 */
export const LOI_RATES = {
  /** For each side. */
  escrow: { base: 30_000, perThousand: 175 },
  /** Notary, recording, couriers: what usually comes together at a closing, for each side. */
  otherBps: 20,
  /** For every started $500: the county's everywhere, the City of Los Angeles adds its own. */
  tax: { city: 225, county: 55, unit: 50_000 },
  /** One policy. */
  titleBps: 25,
  /** What the city takes from the seller, of the whole price. */
  ula: { high: { bps: 550, from: 1_090_000_000 }, low: { above: 540_000_000, bps: 400 } },
} as const;

const escrowPerSide = (price: number) => LOI_RATES.escrow.base + Math.floor((price * LOI_RATES.escrow.perThousand + 50_000) / 100_000);
export const usualOtherCosts = (price: number) => roundedShare(price, LOI_RATES.otherBps);
/** Sales of up to $100 are not taxed. */
const taxUnits = (price: number) => (price > 10_000 ? Math.ceil(price / LOI_RATES.tax.unit) : 0);
const countyTax = (price: number) => taxUnits(price) * LOI_RATES.tax.county;
const cityTax = (price: number) => taxUnits(price) * LOI_RATES.tax.city;
const { high, low } = LOI_RATES.ula;
const ulaBps = (price: number) => (price >= high.from ? high.bps : price > low.above ? low.bps : 0);

type Shares = [buyer: number | null, seller: number | null];

/** What was entered for a side counts; otherwise its part of the estimate. An odd cent goes to the buyer. */
function sharesOf({ buyerCents, payer, sellerCents }: LoiCost, estimate: number | null): Shares {
  switch (payer) {
    case "BUYER": return [buyerCents ?? estimate, 0];
    case "SELLER": return [0, sellerCents ?? estimate];
    case "SPLIT": return [buyerCents ?? (estimate === null ? null : Math.ceil(estimate / 2)), sellerCents ?? (estimate === null ? null : Math.floor(estimate / 2))];
    case "NONE": return [0, 0];
    default: return [null, null];
  }
}

const entered = ({ buyerCents, payer, sellerCents }: LoiCost) =>
  payer === "BUYER" ? buyerCents !== null : payer === "SELLER" ? sellerCents !== null : buyerCents !== null && sellerCents !== null;

/** Null while there is no price to calculate with, or nobody has said how much of it is paid down. */
export function calculateLoi(terms: LoiTerms): LoiMoney | null {
  const { agentFee, down, financing, possession, price, warranty } = terms;
  if (!price || (financing.type !== "CASH" && !down)) return null;

  const lines: LoiLine[] = [];
  const add = (key: LoiLineKey, [buyerCents, sellerCents]: Shares, isEntered: boolean) => {
    lines.push({ basis: buyerCents === null || sellerCents === null ? "UNKNOWN" : isEntered ? "ENTERED" : "ESTIMATE", buyerCents, key, sellerCents });
  };
  const addCost = (key: LoiLineKey, cost: LoiCost, estimate: number | null) => {
    if (cost.payer !== "NONE") add(key, sharesOf(cost, estimate), entered(cost));
  };

  addCost("escrow", terms.escrow, escrowPerSide(price) * 2);
  addCost("title", terms.title, roundedShare(price, LOI_RATES.titleBps));
  addCost("transferTax", terms.transferTax, countyTax(price) + (terms.city === "YES" ? cityTax(price) : 0));
  const ula = terms.ulaCents ?? (terms.city === "YES" ? roundedShare(price, ulaBps(price)) : 0);
  if (ula) add("ula", [0, ula], terms.ulaCents !== null);
  if (agentFee) {
    const fee = agentFee.amount ? centsOf(agentFee.amount, price) : null;
    add("buyerAgent", agentFee.payer === "BUYER" ? [fee, 0] : agentFee.payer === "SELLER" ? [0, fee] : [null, null], true);
  }
  if (warranty) {
    // A split without shares is one in half; a single payer has the whole budget.
    const shares = warranty.payer === "SPLIT" ? warranty : { buyerCents: null, payer: warranty.payer, sellerCents: null };
    add("warranty", sharesOf(shares, warranty.maximumCents), true);
  }
  addCost("retrofit", terms.retrofit, null);
  addCost("hoaDocuments", terms.hoaDocuments, null);
  addCost("hoaCertificate", terms.hoaCertificate, null);
  addCost("hoaTransfer", terms.hoaTransfer, null);
  if (terms.itemsCharge) {
    const { buyerCents, payer } = terms.itemsCharge;
    // The buyer pays it to the seller, on top of the price. Any other payer only stands in old letters.
    if (payer === "BUYER") add("itemsCharge", [buyerCents, buyerCents === null ? null : 0 - buyerCents], true);
    else addCost("itemsCharge", terms.itemsCharge, null);
  }
  add("buyerOther", [usualOtherCosts(price), 0], false);
  add("sellerOther", [0, usualOtherCosts(price)], false);

  const creditCents = terms.credit?.cents ?? 0;
  // More than the price is an error for the person who writes it, and until then no reason for a sum that nobody pays.
  const downCents = financing.type === "CASH" || !down ? price : Math.min(centsOf(down, price), price);
  const loanCents = price - downCents;
  const rent = possession.type === "RENT_BACK" ? possession : null;
  const rentBackCents = rent?.paid === "ESCROW" ? rent.cents ?? 0 : 0;
  const buyerCosts = sum(lines, "buyerCents");
  const sellerCosts = sum(lines, "sellerCents");
  return {
    buyer: { cashCents: downCents + buyerCosts - creditCents - rentBackCents, complete: lines.every(({ buyerCents }) => buyerCents !== null), costsCents: buyerCosts },
    calculationVersion: LOI_CALCULATION_VERSION,
    creditCents,
    depositCents: centsOf(terms.deposit, price),
    downCents,
    lines,
    loanCents,
    monthlyRentCents: rent?.paid === "MONTHLY" ? rent.cents ?? 0 : 0,
    priceCents: price,
    rentBackCents,
    seller: {
      cashCents: price - (financing.type === "SELLER" ? loanCents : 0) - sellerCosts - creditCents - rentBackCents,
      complete: lines.every(({ sellerCents }) => sellerCents !== null), costsCents: sellerCosts,
    },
  };
}

/**
 * What comes on top for this side if the home is inside the City of Los Angeles, as long as nobody knows whether it is. Null
 * once somebody does, or when it changes nothing. No amount for a result with other rates than today's; before version 8
 * nobody could answer "Not sure".
 */
export function cityPart(role: LoiRole, terms: LoiTerms, version: number = LOI_CALCULATION_VERSION): { cents: number | null; keys: ("transferTax" | "ula")[] } | null {
  if (terms.city === "NO" || terms.city === "YES" || version < 8) return null;
  const [inside, outside] = [calculateLoi({ ...terms, city: "YES" }), calculateLoi({ ...terms, city: "NO" })];
  if (!inside || !outside) return null;
  const side = role === "BUYER" ? "buyerCents" : "sellerCents";
  const more = (key: LoiLineKey) => (inside.lines.find((line) => line.key === key)?.[side] ?? 0) - (outside.lines.find((line) => line.key === key)?.[side] ?? 0);
  const keys = (["transferTax", "ula"] as const).filter((key) => more(key) > 0);
  return keys.length ? { cents: version === LOI_CALCULATION_VERSION ? keys.reduce((total, key) => total + more(key), 0) : null, keys } : null;
}

/**
 * A lower price that leaves the seller more: Measure ULA takes its share of the whole price as soon as that is above a step.
 * Null when there is none, when nobody has said that the home is in the city, or when its part was quoted.
 */
export function moreForLess(terms: LoiTerms, own: LoiOwnCosts): { cashCents: number; priceCents: number } | null {
  const { city, financing, price, ulaCents } = terms;
  if (!price || city !== "YES" || financing.type === "SELLER" || ulaCents !== null || !calculateLoi(terms)) return null;
  const left = (at: number) => withOwnCosts(moneyFor("SELLER", calculateLoi(withPrice(terms, at))!), own).cashCents!;
  const { high, low } = LOI_RATES.ula;
  const [best] = [high.from - 100, low.above].filter((at) => at < price).map((at) => ({ cashCents: left(at), priceCents: at })).sort((one, other) => other.cashCents - one.cashCents);
  return best && best.cashCents > left(price) ? best : null;
}

const sum = (lines: LoiLine[], side: "buyerCents" | "sellerCents") => lines.reduce((total, line) => total + (line[side] ?? 0), 0);

/* -------------------------------------------- Results that are already stored -------------------------------------------- */

/**
 * The result that was stored with a version, in today's shape. Versions 1 to 7 stored totals and, later on, some single
 * amounts: those become lines, and what is left of the total becomes "rest", so the lines always add up to what the two
 * people saw. Version 1 had no totals at all.
 */
export function readMoney(stored: unknown, terms: LoiTerms): LoiMoney {
  const summary = stored as Record<string, number | null> & { buyerClosingCostEstimateComplete?: boolean; closingCostEstimateComplete?: boolean; sellerClosingCostEstimateComplete?: boolean };
  const version = summary.calculationVersion ?? 1;
  if (version >= 8) return stored as LoiMoney;

  const amount = (key: string) => summary[key] ?? null;
  const known = (key: string) => summary[key] ?? 0;
  const priceCents = terms.price ?? 0;
  const loanCents = known("loanAmountCents");
  const rentBackCents = known("rentBackAtClosingCents");
  const base = {
    calculationVersion: version, creditCents: terms.credit?.cents ?? 0, depositCents: known("earnestMoneyCents"), downCents: priceCents - loanCents,
    loanCents, monthlyRentCents: known("monthlyRentBackCents"), priceCents, rentBackCents,
  };
  const nothing: LoiSide = { cashCents: null, complete: false, costsCents: null };
  if (version < 2) return { ...base, buyer: nothing, lines: [], seller: nothing };

  const lines: LoiLine[] = [];
  const add = (key: LoiLineKey, buyerCents: number | null, sellerCents: number | null, isEntered = true) => {
    if (buyerCents !== 0 || sellerCents !== 0) lines.push({ basis: buyerCents === null || sellerCents === null ? "UNKNOWN" : isEntered ? "ENTERED" : "ESTIMATE", buyerCents, key, sellerCents });
  };
  if (version >= 4) add("escrow", amount("buyerEscrowCents"), amount("sellerEscrowCents"), entered(terms.escrow));
  if (version >= 6) add("title", amount("buyerTitleInsuranceCents"), amount("sellerTitleInsuranceCents"), entered(terms.title));
  if (version >= 5) {
    const ula = known("measureUlaCents");
    const seller = amount("sellerTransferTaxCents");
    add("transferTax", amount("buyerTransferTaxCents"), seller === null ? null : seller - ula, terms.city !== "YES");
    add("ula", 0, ula, terms.city !== "YES");
  }
  if (terms.agentFee) {
    const fee = amount("buyerAgentCommissionCents");
    const { payer } = terms.agentFee;
    add("buyerAgent", payer === "BUYER" ? fee : payer ? 0 : null, payer === "SELLER" ? fee : payer ? 0 : null);
  }
  add("sellerAgent", 0, known("sellerAgentCommissionCents"));
  if (version >= 3) add("warranty", amount("buyerHomeWarrantyCents"), amount("sellerHomeWarrantyCents"));
  if (version >= 6) {
    const [buyerOther, sellerOther, usual] = [amount("buyerOtherClosingCostsCents"), amount("sellerOtherClosingCostsCents"), usualOtherCosts(priceCents)];
    add("buyerOther", buyerOther, 0, buyerOther !== usual);
    add("sellerOther", 0, sellerOther, sellerOther !== usual);
  }

  const buyerCosts = known("buyerClosingCostsCents");
  // These totals counted the rent paid at the closing among the seller's costs.
  const sellerCosts = known("sellerClosingCostsCents") - rentBackCents;
  add("rest", buyerCosts - sum(lines, "buyerCents"), sellerCosts - sum(lines, "sellerCents"));
  return {
    ...base,
    buyer: {
      cashCents: known("buyerCashDueAtClosingCents") + base.depositCents,
      complete: (summary.buyerClosingCostEstimateComplete ?? summary.closingCostEstimateComplete) === true, costsCents: buyerCosts,
    },
    lines,
    seller: {
      cashCents: known("sellerCashBeforePayoffsCents"),
      complete: (summary.sellerClosingCostEstimateComplete ?? summary.closingCostEstimateComplete) === true, costsCents: sellerCosts,
    },
  };
}

/* ------------------------------------------------- What one side may see ------------------------------------------------- */

export type LoiMyLine = Pick<LoiLine, "basis" | "key"> & { cents: number | null };
export type LoiMyMoney = Omit<LoiMoney, "buyer" | "lines" | "seller"> & LoiSide & {
  /** The costs this person pays or shares. */
  lines: LoiMyLine[];
  /** The costs the other person pays alone. No amounts. */
  theirs: LoiLineKey[];
};

/** What each side pays besides, which is no business of the other one. */
const PRIVATE: Record<LoiRole, LoiLineKey[]> = { BUYER: ["buyerOther"], SELLER: ["sellerAgent", "sellerOther"] };

/** One side's own sums. The other side's are left out completely: a total would give away what a private cost comes to. */
export function moneyFor(role: LoiRole, money: LoiMoney): LoiMyMoney {
  const { buyer, lines, seller, ...common } = money;
  const mine = role === "BUYER" ? "buyerCents" as const : "sellerCents" as const;
  const theirs = role === "BUYER" ? "sellerCents" as const : "buyerCents" as const;
  const hidden = PRIVATE[role === "BUYER" ? "SELLER" : "BUYER"];
  return {
    ...common,
    ...(role === "BUYER" ? buyer : seller),
    lines: lines.filter((line) => !hidden.includes(line.key) && (line[mine] !== 0 || line[theirs] === 0))
      .map((line) => ({ basis: line[mine] === null ? "UNKNOWN" : line.basis === "UNKNOWN" ? "ENTERED" : line.basis, cents: line[mine], key: line.key })),
    theirs: lines.filter((line) => line.key !== "rest" && !hidden.includes(line.key) && line[mine] === 0 && line[theirs] !== 0).map(({ key }) => key),
  };
}

const isOther = ({ key }: LoiMyLine) => key === "buyerOther" || key === "sellerOther";

/** A result, fresh or stored, with what its person expects to pay besides. Where they have noted nothing, our estimate counts. */
export function withOwnCosts(money: LoiMyMoney, { agent, other }: LoiOwnCosts): LoiMyMoney {
  if (money.cashCents === null || money.costsCents === null) return money;
  const before = money.lines.find(isOther);
  // Before version 6 other costs were not told apart, so nobody can replace them there. An estimate stays what it was then.
  const after: LoiMyLine | undefined = !before || (other === null && before.basis === "ESTIMATE") ? before
    : { ...before, basis: other === null ? "ESTIMATE" : "ENTERED", cents: other ?? usualOtherCosts(money.priceCents) };
  const lines: LoiMyLine[] = [
    ...money.lines.filter((line) => line.key !== "sellerAgent" && !isOther(line)),
    ...(agent ? [{ basis: "ENTERED", cents: centsOf(agent, money.priceCents), key: "sellerAgent" } as const] : []),
    ...(after ? [after] : []),
  ];
  const costs = (all: LoiMyLine[]) => all.reduce((total, { cents }) => total + (cents ?? 0), 0);
  const more = costs(lines) - costs(money.lines);
  return { ...money, cashCents: money.cashCents + (after?.key === "buyerOther" ? more : -more), costsCents: money.costsCents + more, lines };
}
