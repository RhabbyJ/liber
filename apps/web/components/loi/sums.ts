import { calculateLoi, cityPart, LOI_CALCULATION_VERSION, LOI_RATES, moneyFor, moreForLess, withOwnCosts, type LoiLineKey, type LoiMyMoney } from "@liber/validators/src/loi-money";
import type { LoiOwnCosts, LoiRole, LoiTerms } from "@liber/validators/src/loi-terms";
import { exactMoney, inSentence, listOf, shortMoney } from "../../lib/format";
import { percent, wholeDollars } from "./fields";

/**
 * What a letter comes to for one person, how, and what that leaves out, in words: beside the letter, in the review, in the
 * lists and in the PDF. All of it in whole dollars.
 */
export type Sums = {
  /** Below the lines: how much of it is due when. */
  after: string[];
  /** The rates and the unknowns in it. Two sums say something about the terms only when these are the same. */
  basis: string;
  /** Right under the total, which would mislead without it. */
  beside: string[];
  /** Whether every cost is in it. */
  complete: boolean;
  label: string;
  /** In the order they are added up. They come to exactly `total`. */
  lines: SumLine[];
  /** What the total leaves out. */
  notes: string[];
  /** In cents. Null for the very first letters, which had no totals. */
  total: number | null;
};
type SumLine = {
  /** Signed, in cents. Null while nobody knows it. */
  cents: number | null;
  key: string;
  label: string;
  /** Why it is this much. */
  note?: string;
};

export const SUM_LABEL: Record<LoiRole, string> = { BUYER: "Estimated cash needed", SELLER: "Your cash before loan payoff" };

const LABELS: Record<LoiLineKey, string> = {
  buyerAgent: "Buyer's agent commission", buyerOther: "Other closing costs", escrow: "Escrow fee", hoaCertificate: "HOA certificate", hoaDocuments: "HOA documents",
  hoaTransfer: "HOA transfer fee", itemsCharge: "Charge for what stays", rest: "Other costs", retrofit: "Required safety fixes", sellerAgent: "Your agent's commission",
  sellerOther: "Other closing costs", title: "Title insurance", transferTax: "Transfer tax", ula: "Measure ULA", warranty: "Home warranty",
};
const namesOf = (keys: LoiLineKey[]) => listOf(keys.map((key) => (key === "ula" ? LABELS.ula : inSentence(LABELS[key]))));
/** What a home costs per year or what a lender asks for is in no letter. */
const LEFT_OUT: Record<LoiRole, string> = {
  BUYER: "Property tax, homeowners insurance and lender fees are not included.", SELLER: "Property tax you still owe is not included.",
};

const dollars = (cents: number) => exactMoney(cents / 100);
/** What goes off has a minus: "$1,090,412", "−$29,500". */
export const signed = (cents: number) => (cents < 0 ? `−${dollars(-cents)}` : dollars(cents));

/** The rate an estimate is worked out with, so that it gives the amount beside it. */
function rateOf(key: LoiLineKey, terms: LoiTerms) {
  const { escrow, otherBps, tax, titleBps, ula: { high, low } } = LOI_RATES;
  const half = (key === "title" || key === "transferTax") && terms[key].payer === "SPLIT" ? "half of " : "";
  switch (key) {
    case "buyerOther": case "sellerOther": return `${percent(otherBps)} of the price for notary, recording and couriers`;
    case "escrow": {
      // Each side has a fee of its own, and one of them may pay both.
      const fees = terms.escrow.payer === "SPLIT" ? 1 : 2;
      return `${dollars(escrow.base * fees)} and ${dollars(escrow.perThousand * fees)} for each $1,000 of the price${fees > 1 ? ", for both sides" : ""}`;
    }
    case "title": return `${half}${percent(titleBps)} of the price`;
    case "transferTax": {
      const inside = terms.city === "YES";
      return `${half}${dollars(tax.county + (inside ? tax.city : 0))} for each ${dollars(tax.unit)} of the price, to the county${inside ? " and the city" : ""}`;
    }
    case "ula": return `${percent(low.bps)} of the whole price once it is above ${shortMoney(low.above / 100)}, ${percent(high.bps)} from ${shortMoney(high.from / 100)}`;
    default: return null;
  }
}

/** `other` is the other person's first name. `terms` are the ones the money was worked out from. */
export function sumsOf(role: LoiRole, money: LoiMyMoney, terms: LoiTerms, other: string): Sums {
  const { calculationVersion, cashCents, creditCents, depositCents, downCents, monthlyRentCents, priceCents, rentBackCents, theirs } = money;
  const label = SUM_LABEL[role];
  if (cashCents === null) {
    return { after: [], basis: "", beside: [], complete: false, label, lines: [], notes: ["When this version was submitted, LiberDoor did not work out costs yet."], total: null };
  }

  const buying = role === "BUYER";
  // What an older result was worked out with may have changed since, so it is not explained with the rates of today.
  const current = calculationVersion === LOI_CALCULATION_VERSION;
  const whyOf = ({ basis, key }: LoiMyMoney["lines"][number]) => {
    if (basis === "UNKNOWN") return "Nobody knows the amount yet";
    if (basis === "ENTERED" && (key === "buyerOther" || key === "sellerAgent" || key === "sellerOther")) return "What you noted for this home";
    // One quote is enough for the side it is for, whatever is still estimated for the other one.
    const quoted = (key === "escrow" || key === "title" || key === "transferTax") && terms[key][buying ? "buyerCents" : "sellerCents"] !== null;
    if (basis === "ENTERED" || quoted) return undefined;
    const rate = current && rateOf(key, terms);
    return rate ? `Estimate: ${rate}` : "Estimate";
  };
  const lines: SumLine[] = [];
  let exact = 0;
  const add = (key: string, words: string, amount: number | null, note?: string) => {
    // Rounded as steps of the running sum, the lines still come to the total, and none of them is off by a dollar.
    const before = wholeDollars(exact);
    exact += (amount ?? 0) * (buying || key === "price" ? 1 : -1);
    lines.push({ cents: amount === null ? null : wholeDollars(exact) - before, key, label: words, note });
  };
  if (buying && downCents < priceCents) add("down", "Down payment", downCents);
  else add("price", "Price", priceCents);
  // Only when the seller lends the money is it missing from what they get.
  const lent = buying ? 0 : priceCents - (money.costsCents ?? 0) - creditCents - rentBackCents - cashCents;
  if (lent) add("lent", `Loan you give ${other}`, lent);
  for (const line of money.lines) add(line.key, LABELS[line.key], line.cents, whyOf(line));
  if (creditCents) add("credit", "Seller credit", buying ? -creditCents : creditCents);
  if (rentBackCents) add("rent", buying ? "Rent from the seller" : "Rent you pay the buyer", buying ? -rentBackCents : rentBackCents);

  const [total, deposit] = [wholeDollars(cashCents), wholeDollars(depositCents)];
  const unknown = money.lines.filter(({ cents }) => cents === null).map(({ key }) => key);
  const city = cityPart(role, terms, calculationVersion);
  const inCity = "if the home is in the City of Los Angeles";
  // Only the City of Los Angeles is asked about, and the rates of the others are not known here.
  const mayBeMore = current && terms.city !== "YES" && terms.transferTax[buying ? "buyerCents" : "sellerCents"] === null && money.lines.some(({ cents, key }) => key === "transferTax" && cents);
  const cityTaxes = city && listOf(city.keys.map((key) => (key === "ula" ? LABELS.ula : "the city's transfer tax")));
  return {
    after: [
      ...(buying && depositCents ? [total < deposit
        ? `You pay the deposit of ${dollars(deposit)} first. ${dollars(deposit - total)} ${total < 0 ? "comes" : "of it comes"} back at closing.`
        : `${dollars(deposit)} of it is the deposit. ${dollars(total - deposit)} is due at closing.`] : []),
      ...(monthlyRentCents ? [`After closing ${buying ? "the seller pays you" : "you pay the buyer"} ${dollars(monthlyRentCents)} a month in rent.`] : []),
    ],
    basis: [calculationVersion, ...unknown, ...(city?.keys ?? [])].join(" "),
    beside: [
      ...(lent ? [`and ${dollars(wholeDollars(lent))} that ${other} pays back`] : []),
      ...(city?.cents ? [`or ${signed(wholeDollars(cashCents + (buying ? city.cents : -city.cents)))} ${inCity}`] : []),
    ],
    complete: money.complete && !city,
    label,
    lines,
    notes: [
      ...(unknown.length ? [`Not counted yet: ${namesOf(unknown)}.`] : []),
      ...(city ? [`${unknown.length ? "Also not counted" : "Not counted yet"}: ${cityTaxes}${city.cents === null ? "" : `, ${dollars(wholeDollars(city.cents))}`} ${inCity}.`] : []),
      // Results from before did not keep which ones.
      ...(!money.complete && !unknown.length ? ["Some costs were not known then and are left out."] : []),
      ...(theirs.length ? [`${other} pays: ${namesOf(theirs)}.`] : []),
      ...(mayBeMore ? ["Some cities, such as Culver City and Santa Monica, add a transfer tax of their own, which is not counted."] : []),
      LEFT_OUT[role],
      ...(current ? [] : ["Worked out with the rates of the time it was submitted."]),
    ],
    total,
  };
}

/** The sums while somebody writes, by the rates of today. Null while the price or the down payment is missing. */
export function sumsNow(role: LoiRole, terms: LoiTerms, other: string, own: LoiOwnCosts): Sums | null {
  const money = calculateLoi(terms);
  if (!money) return null;
  const sums = sumsOf(role, withOwnCosts(moneyFor(role, money), own), terms, other);
  const better = role === "SELLER" ? moreForLess(terms, own) : null;
  return better ? { ...sums, beside: [...sums.beside, `At ${dollars(better.priceCents)} you would keep ${dollars(wholeDollars(better.cashCents))}.`] } : sums;
}

/** What a change does to somebody's sum: "$4,000 more", "$12,500 less". Null when it stays, or when the two can't be held against each other. */
export function differenceOf(before: Sums | null, after: Sums | null) {
  if (!before || !after || before.total === null || after.total === null || before.basis !== after.basis) return null;
  const apart = after.total - before.total;
  return apart ? `${dollars(Math.abs(apart))} ${apart > 0 ? "more" : "less"}` : null;
}
