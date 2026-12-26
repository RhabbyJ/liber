/**
 * What a letter of intent says. One key is one term, so adding a term means one key here and one entry in the table that
 * words it (apps/web/components/loi/fields.ts). Free of zod, because pages use it to read and to check while somebody types.
 */

import { hasSomething } from "./plain";

export const LOI_SCHEMA_VERSION = 2;
/** How long the other person has to answer a version. */
export const LOI_RESPONSE_HOURS = 48;
/** The deposit of every new letter: 3% of the price. */
const LOI_DEPOSIT = { bps: 300 } as const;
export const LOI_MAX_CENTS = 10_000_000_000;
export const LOI_MAX_CLOSING_DAYS = 90;
/** For anything else that takes days. */
export const LOI_MAX_DAYS = 365;
/** What a seller may ask for a loan, in hundredths of a percent. */
export const LOI_MAX_RATE = 5_000;
/** How much fits into the longer texts, in characters the way people count them. */
export const LOI_LONGEST = {
  condition: 2_000, costsNote: 2_000, creditNote: 500, excluded: 2_000, exclusions: 4_000, extras: 1_000, item: 120, items: 50, loanNote: 1_000, otherLoan: 500, possession: 1_000,
  saleConditions: 2_000, special: 4_000, vesting: 500,
} as const;

export type LoiRole = "BUYER" | "SELLER";
/** A share of the price or a sum, kept the way the person said it: 20% stays 20% when the price changes. */
export type LoiAmount = { bps: number } | { cents: number };
export type LoiPayer = "BUYER" | "NONE" | "SELLER" | "SPLIT";
/** Who pays for something, and what each side pays once somebody has a quote. Null means nobody has said. */
export type LoiCost = { buyerCents: number | null; payer: LoiPayer | null; sellerCents: number | null };
export type LoiContact = { company: string; email: string; name: string; phone: string };
export type LoiAgent = LoiContact & { license: string };
/** Who sells, for whoever prepares the agreement. A seller can add it once both have agreed; it is no part of the terms. */
export type LoiSeller = Pick<LoiContact, "email" | "name" | "phone">;

export type LoiFinancing =
  | { type: "CASH" }
  | { loan: "CONVENTIONAL" | "FHA" | "OTHER" | "REHAB" | "VA"; note: string; type: "LOAN" }
  /** The seller lends the rest of the price. */
  | {
    amortizationMonths: number | null;
    balloonMonth: number | null;
    interestOnly: boolean;
    note: string;
    /** To a tenth: rates come in eighths of a percent, 6.125%. */
    rateBps: number | null;
    termMonths: number | null;
    type: "SELLER";
  };

export type LoiPossession =
  | { type: "CLOSING" }
  | { days: number | null; type: "LATER" }
  /** The seller stays on and pays rent. New letters use ESCROW (one sum at closing) or MONTHLY. */
  | { cents: number | null; days: number | null; paid: "DAILY" | "ESCROW" | "MONTHLY" | "WEEKLY"; type: "RENT_BACK" }
  | { estoppel: boolean; note: string; type: "TENANT" }
  | { note: string; type: "OTHER" };

/** `maximumCents` is the budget; the shares only matter when it is split other than in half. */
export type LoiWarranty = LoiCost & { company: string; extras: string; maximumCents: number | null; note: string };

export type LoiTerms = {
  schemaVersion: typeof LOI_SCHEMA_VERSION;

  /** In cents. Null while nobody has named one. */
  price: number | null;
  financing: LoiFinancing;
  /** Null for cash. */
  down: LoiAmount | null;
  /** Only with a loan. */
  lender: LoiContact | null;
  deposit: LoiAmount;
  credit: { cents: number | null; note: string } | null;

  /** Days. Null is "none" for a contingency or a review, and "missing" for the closing. */
  closingDays: number | null;
  inspectionDays: number | null;
  appraisalDays: number | null;
  loanDays: number | null;
  disclosureDays: number | null;
  titleDays: number | null;
  possession: LoiPossession;

  escrow: LoiCost;
  escrowCompany: LoiContact | null;
  title: LoiCost;
  titleCompany: LoiContact | null;
  transferTax: LoiCost;
  /** Whether the home is inside the City of Los Angeles, which has transfer taxes of its own. */
  city: "NO" | "UNSURE" | "YES" | null;
  /** A quote for Measure ULA. Null follows the price. */
  ulaCents: number | null;
  retrofit: LoiCost;
  hoaDocuments: LoiCost;
  hoaCertificate: LoiCost;
  hoaTransfer: LoiCost;
  warranty: LoiWarranty | null;
  /** The commission of the buyer's agent. */
  agentFee: { amount: LoiAmount | null; payer: LoiRole | null } | null;
  costsNote: string;

  included: string[];
  excluded: string;
  /** Only when the items cost extra. */
  itemsCharge: LoiCost | null;
  condition: string;
  saleConditions: string;
  /** Only the seller can answer. Answers from before that rule do not say who gave them. */
  death: { answer: "NO" | "YES"; fromSeller: boolean } | null;

  special: string;
  exclusions: string;

  buyerName: string;
  buyerContact: LoiContact;
  vesting: string;
  agent: LoiAgent | null;
};
export type LoiKey = Exclude<keyof LoiTerms, "schemaVersion">;

/**
 * What somebody expects to pay besides: an agent of their own, which only a seller has, and everything else. It belongs to
 * the home and counts in every letter for it, but stands in none. Nobody else learns of it.
 */
export type LoiOwnCosts = { agent: LoiAmount | null; other: number | null };
export const NO_OWN_COSTS: LoiOwnCosts = { agent: null, other: null };

export const NO_CONTACT: LoiContact = { company: "", email: "", name: "", phone: "" };
export const paidBy = (payer: LoiPayer | null, cents: number | null = null): LoiCost => ({
  buyerCents: payer === "BUYER" ? cents : payer === "SPLIT" && cents !== null ? Math.ceil(cents / 2) : null,
  payer,
  sellerCents: payer === "SELLER" ? cents : payer === "SPLIT" && cents !== null ? Math.floor(cents / 2) : null,
});

/** Everything unsaid. Older letters are read onto this, so a term added later never breaks them. */
export const EMPTY_TERMS: LoiTerms = {
  agent: null, agentFee: null, appraisalDays: null, buyerContact: NO_CONTACT, buyerName: "", city: null, closingDays: null,
  condition: "", costsNote: "", credit: null, death: null, deposit: LOI_DEPOSIT, disclosureDays: null, down: null, escrow: paidBy(null),
  escrowCompany: null, excluded: "", exclusions: "", financing: { type: "CASH" },
  hoaCertificate: paidBy(null), hoaDocuments: paidBy(null), hoaTransfer: paidBy(null),
  included: [], inspectionDays: null, itemsCharge: null, lender: null, loanDays: null, possession: { type: "CLOSING" }, price: null,
  retrofit: paidBy(null), saleConditions: "", schemaVersion: LOI_SCHEMA_VERSION, special: "",
  title: paidBy(null), titleCompany: null, titleDays: null, transferTax: paidBy(null), ulaCents: null, vesting: "", warranty: null,
};

/** The usual days that go with a way of paying: a lender wants its approval and an appraisal, cash needs neither. */
const usualDays = (financing: LoiFinancing["type"]) => ({ appraisalDays: financing === "LOAN" ? 17 : null, loanDays: financing === "LOAN" ? 17 : null });

/** A first letter that is already reasonable: the asking price, the buyer's own way of paying, and the customary split of costs. */
export function firstTerms({ downPayment, financing, hoaMonthly, price }: {
  /** In dollars, like everything a profile or a home says. */
  downPayment: number | null;
  financing: "CASH" | "CONVENTIONAL" | "OTHER" | null;
  hoaMonthly: number | null;
  price: number | null;
}): LoiTerms {
  const cash = financing === "CASH";
  const cents = price ? Math.round(price * 100) : null;
  const down = downPayment ? Math.round(downPayment * 100) : 0;
  const hoa = (payer: LoiPayer | null) => paidBy(hoaMonthly ? payer : "NONE");
  return {
    ...EMPTY_TERMS,
    ...usualDays(cash ? "CASH" : "LOAN"),
    closingDays: 30,
    disclosureDays: 7,
    down: cash ? null : down > 0 && cents && down < cents ? { cents: down } : { bps: 2_000 },
    escrow: paidBy("SPLIT"),
    financing: cash ? { type: "CASH" } : { loan: financing === "OTHER" ? "OTHER" : "CONVENTIONAL", note: "", type: "LOAN" },
    hoaCertificate: hoa(null),
    hoaDocuments: hoa("SELLER"),
    hoaTransfer: hoa(null),
    inspectionDays: 10,
    lender: cash ? null : NO_CONTACT,
    price: cents,
    retrofit: paidBy("SELLER"),
    title: paidBy("SELLER"),
    titleDays: 7,
    transferTax: paidBy("SELLER"),
  };
}

/* ------------------------------------------------ Reading stored letters ------------------------------------------------ */

/**
 * Terms as they are stored, in today's shape and with nothing else in them. Letters from before 2026-12-24 are translated, and
 * nothing they said is dropped. What each side had noted for itself still stands in them as well: that is left out here, so
 * nobody gets it from a letter. It is kept in "LoiOwnCosts".
 */
export function readTerms(stored: unknown): LoiTerms {
  const saved = bag(stored);
  if (saved.schemaVersion !== LOI_SCHEMA_VERSION) return fromFirstSchema(saved);
  return Object.fromEntries(Object.entries(EMPTY_TERMS).map(([key, unsaid]) => [key, saved[key] ?? unsaid])) as LoiTerms;
}

type Bag = Record<string, unknown>;
const bag = (value: unknown): Bag => (value && typeof value === "object" && !Array.isArray(value) ? (value as Bag) : {});
const text = (value: unknown) => (typeof value === "string" ? value : "");
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const contact = (value: unknown): LoiContact => {
  const { company, email, name, phone } = bag(value);
  return { company: text(company), email: text(email), name: text(name), phone: text(phone) };
};
const spoken = (...parts: string[]) => parts.map((part) => part.trim()).filter(Boolean).join("\n");

const OLD_PAYER: Record<string, LoiPayer> = { BUYER: "BUYER", EACH_OWN: "SPLIT", NOT_APPLICABLE: "NONE", OTHER: "SPLIT", SELLER: "SELLER", SPLIT_EQUALLY: "SPLIT" };
const oldPayer = (value: unknown) => OLD_PAYER[text(value)] ?? null;

/** A cost whose quote was one amount for the payer, or one per side when each paid their own. */
function oldCost(payerCode: unknown, estimate: unknown): LoiCost {
  const { amountCents, buyerCents, sellerCents } = bag(estimate);
  return payerCode === "EACH_OWN" || payerCode === "OTHER"
    ? { buyerCents: count(buyerCents), payer: "SPLIT", sellerCents: count(sellerCents) }
    : paidBy(oldPayer(payerCode), count(amountCents));
}

function fromFirstSchema(saved: Bag): LoiTerms {
  const part = (key: string) => bag(saved[key]);
  const costs = part("costsAndCredits");
  const disclosures = part("disclosures");
  const estimates = bag(costs.closingCostEstimates);
  const funding = part("funding");
  const hoa = part("hoa");
  const items = part("personalProperty");
  const itemized = bag(estimates.itemizedCosts);
  const parties = part("parties");
  const escrow = bag(part("providers").escrow);
  const title = bag(part("providers").title);
  const representation = part("representation");
  const timing = part("timing");
  const warranty = bag(costs.homeWarranty);
  const payers = costs.customaryClosingCosts === false ? bag(costs.closingCostPayers) : { governmentRetrofitItems: "SELLER", transferTaxes: "SELLER" };

  const perSide = (payerCode: unknown, buyerCents: unknown, sellerCents: unknown): LoiCost => ({
    buyerCents: payerCode === "SELLER" ? null : count(buyerCents), payer: oldPayer(payerCode), sellerCents: payerCode === "BUYER" ? null : count(sellerCents),
  });
  const days = (key: string) => count(timing[key]) || null;
  const answer = text(disclosures.deathOnProperty);
  const commission = text(representation.commissionAmount);
  const itemsCents = count(bag(itemized.personalProperty).amountCents);
  const represented = representation.buyerRepresented === true;
  const taxedByCity = costs.transferTaxSchedule === "LA_CITY_2026_2027";
  return {
    ...EMPTY_TERMS,
    agent: represented ? { ...contact(representation.agent), license: text(bag(representation.agent).license) } : null,
    agentFee: represented ? { amount: parseCommission(commission), payer: oldPayer(representation.commissionPayer) as LoiRole | null } : null,
    appraisalDays: days("appraisalContingencyDays"),
    buyerContact: contact(parties.buyerContact),
    buyerName: text(parties.buyerLegalName),
    city: taxedByCity ? "YES" : null,
    closingDays: days("closingDays"),
    condition: text(disclosures.condition),
    costsNote: spoken(text(costs.alternateClosingCostAllocation), text(estimates.note),
      represented && commission && !parseCommission(commission) ? `Buyer's agent commission: ${commission}` : ""),
    credit: count(costs.sellerCreditCents) || text(costs.sellerCreditNote) ? { cents: count(costs.sellerCreditCents), note: text(costs.sellerCreditNote) } : null,
    death: answer === "NO" || answer === "YES" ? { answer, fromSeller: disclosures.deathOnPropertyProvidedBy === "SELLER" } : null,
    deposit: oldDeposit(part("deposit")),
    disclosureDays: days("sellerDisclosureReviewDays"),
    down: funding.type === "FINANCED" ? { cents: count(funding.downPaymentCents) ?? 0 }
      : funding.type === "SELLER_FINANCING" ? { cents: count(funding.cashDownPaymentCents) ?? 0 } : null,
    escrow: perSide(text(escrow.feePayer) || "SELLER", estimates.buyerEscrowCents, estimates.sellerEscrowCents),
    escrowCompany: escrow.choice === "CUSTOM" ? contact(escrow.company) : null,
    excluded: text(items.excludedItems),
    exclusions: text(part("additionalTerms").exclusions),
    financing: oldFinancing(funding),
    hoaCertificate: oldCost(hoa.certificateFeePayer, itemized.hoaCertificate),
    hoaDocuments: oldCost(hoa.documentFeePayer, itemized.hoaDocument),
    hoaTransfer: oldCost(hoa.transferFeePayer, itemized.hoaTransfer),
    included: items.included === true && Array.isArray(items.includedItems) ? items.includedItems.map(text).filter(Boolean) : [],
    inspectionDays: days("inspectionContingencyDays"),
    itemsCharge: items.included === true && (itemsCents !== null || items.payer === "BUYER") ? paidBy(oldPayer(items.payer), itemsCents) : null,
    lender: funding.type === "FINANCED" ? contact(funding.lender) : null,
    loanDays: days("loanContingencyDays"),
    possession: oldPossession(part("possession")),
    price: count(saved.purchasePriceCents) || null,
    retrofit: oldCost(payers.governmentRetrofitItems, itemized.governmentRetrofit),
    saleConditions: text(disclosures.conditionsOfSale),
    special: text(part("additionalTerms").proposedTerms),
    // Before the payer was asked, a quote on the buyer's side meant that both paid.
    title: perSide(text(title.feePayer) || (count(estimates.buyerTitleInsuranceCents) ? "EACH_OWN" : "SELLER"), estimates.buyerTitleInsuranceCents, estimates.sellerTitleInsuranceCents),
    titleCompany: title.choice === "CUSTOM" ? contact(title.company) : null,
    titleDays: days("titleReviewDays"),
    transferTax: oldCost(payers.transferTaxes, taxedByCity ? null : itemized.transferTaxes),
    ulaCents: taxedByCity ? null : count(estimates.sellerMeasureUlaCents),
    vesting: text(parties.vestingNote),
    warranty: warranty.included === true ? {
      ...(oldPayer(warranty.payer) === "SPLIT" ? perSide(warranty.payer, warranty.buyerShareCents, warranty.sellerShareCents) : paidBy(oldPayer(warranty.payer))),
      company: text(warranty.company), extras: text(warranty.specialInclusions), maximumCents: count(warranty.maximumCents) || null, note: text(warranty.payerNote),
    } : null,
  };
}

const oldDeposit = ({ amountCents, basis, percentageBps }: Bag): LoiAmount => (basis === "FIXED" ? { cents: count(amountCents) ?? 0 } : { bps: count(percentageBps) ?? 0 });

function oldFinancing(funding: Bag): LoiFinancing {
  if (funding.type === "FINANCED") return { loan: text(funding.loanType) as "CONVENTIONAL", note: text(funding.note), type: "LOAN" };
  if (funding.type !== "SELLER_FINANCING") return { type: "CASH" };
  return {
    amortizationMonths: count(funding.amortizationMonths), balloonMonth: count(funding.balloonMonth), interestOnly: funding.interestOnly === true,
    note: text(funding.note), rateBps: count(funding.annualInterestBps), termMonths: count(funding.termMonths), type: "SELLER",
  };
}

function oldPossession(possession: Bag): LoiPossession {
  const [days, note] = [count(possession.days ?? possession.daysAfterClosing), text(possession.note)];
  switch (possession.type) {
    case "DAYS_AFTER_CLOSING": return { days, type: "LATER" };
    case "SELLER_RENT_BACK": return {
      cents: count(possession.amountCents), days, paid: possession.frequency === "THROUGH_ESCROW" ? "ESCROW" : (text(possession.frequency) as "MONTHLY"), type: "RENT_BACK",
    };
    case "TENANT_REMAINS": return { estoppel: possession.estoppelRequired === true, note, type: "TENANT" };
    case "OTHER": return { note, type: "OTHER" };
    default: return { type: "CLOSING" };
  }
}

/** "2.5%", "$10,000", "10000": how commissions were typed and stored before they had a type. */
function parseCommission(value: string): LoiAmount | null {
  const typed = value.trim();
  const [, percent] = /^(\d+(?:\.\d{1,2})?)\s*%$/.exec(typed) ?? [];
  if (percent) return Number(percent) <= 100 ? { bps: Math.round(Number(percent) * 100) } : null;
  if (!/^(?:\$\s*)?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(typed)) return null;
  const cents = Math.round(Number(typed.replace(/[$,\s]/g, "")) * 100);
  return cents <= LOI_MAX_CENTS ? { cents } : null;
}

/* ------------------------------------------------------ Changing ------------------------------------------------------ */

/** Half a unit rounds up. The parts are whole numbers and their product stays exact. */
export const roundedShare = (cents: number, bps: number) => Math.floor((cents * bps + 5_000) / 10_000);

/** What an amount comes to at this price. */
export const centsOf = (amount: LoiAmount, price: number) => ("bps" in amount ? roundedShare(price, amount.bps) : amount.cents);
/** What share of the price an amount is, in hundredths of a percent. */
export const bpsOf = (amount: LoiAmount, price: number) => ("bps" in amount ? amount.bps : price > 0 ? Math.round((amount.cents * 10_000) / price) : 0);

/**
 * Another price keeps the same share down, as counters in California usually do: whoever names it must not change the
 * buyer's loan by accident. Only for counters: in a first letter the sum a buyer has stays that sum.
 */
export function withPrice(terms: LoiTerms, price: number | null): LoiTerms {
  const { down, price: before } = terms;
  if (!down || !("cents" in down) || !before || !price) return { ...terms, price };
  // In whole dollars, unless the sum was exact to the cent before.
  const unit = down.cents % 100 ? 1 : 100;
  return { ...terms, down: { cents: Math.round((down.cents / unit) * (price / before)) * unit }, price };
}

/** Another way of paying brings the terms that go with it, and drops the ones that no longer mean anything. */
export function withFinancing(terms: LoiTerms, financing: LoiFinancing): LoiTerms {
  if (financing.type === terms.financing.type) return { ...terms, financing };
  return {
    ...terms,
    ...usualDays(financing.type),
    down: financing.type === "CASH" ? null : terms.down ?? { bps: 2_000 },
    financing,
    lender: financing.type === "LOAN" ? terms.lender ?? NO_CONTACT : null,
  };
}

/** Another payer takes over the quote: one sum when one pays, half each when both do. */
export function withPayer<T extends LoiCost>(cost: T, payer: LoiPayer): T {
  if (payer === cost.payer) return cost;
  const { buyerCents, sellerCents } = cost;
  const quote = cost.payer === "SPLIT" ? (buyerCents === null || sellerCents === null ? null : buyerCents + sellerCents) : buyerCents ?? sellerCents;
  return { ...cost, ...paidBy(payer, payer === "NONE" ? null : quote) };
}

const named = (who: LoiContact | null) => (who && Object.values(who).some((text) => text.trim()) ? who : null);
/** Terms that mean nothing without another one go with it, and a line that somebody emptied is no line. */
const tidyTerms = (terms: LoiTerms): LoiTerms => ({
  ...terms,
  agentFee: terms.agent ? terms.agentFee : null,
  credit: terms.credit?.cents || terms.credit?.note.trim() ? terms.credit : null,
  down: terms.financing.type === "CASH" ? null : terms.down,
  escrowCompany: named(terms.escrowCompany),
  itemsCharge: terms.included.length ? terms.itemsCharge : null,
  lender: terms.financing.type === "LOAN" ? terms.lender : null,
  loanDays: terms.financing.type === "CASH" ? null : terms.loanDays,
  titleCompany: named(terms.titleCompany),
});

/** What a new version starts from. Every new letter has the usual deposit, whatever an old one said. */
export const nextTerms = (terms: LoiTerms): LoiTerms => tidyTerms({ ...terms, deposit: LOI_DEPOSIT });

/* ------------------------------------------------ Terms of an earlier letter ------------------------------------------------ */

/** What people tend to want again in their next letter. The rest belongs to one home, one price or one person: money, names and companies. */
const REUSABLE = [
  "appraisalDays", "closingDays", "costsNote", "disclosureDays", "escrow", "excluded", "exclusions", "hoaCertificate", "hoaDocuments", "hoaTransfer", "included",
  "inspectionDays", "itemsCharge", "loanDays", "possession", "retrofit", "special", "title", "titleDays", "transferTax",
] as const satisfies LoiKey[];
export type ReusableTerms = Pick<LoiTerms, (typeof REUSABLE)[number]> & { financing: { type: LoiFinancing["type"] } };

/** Of a letter only that part, with the way of paying its contingencies were meant for. */
export const reusablePart = (terms: LoiTerms) =>
  ({ ...Object.fromEntries(REUSABLE.map((key) => [key, terms[key]])), financing: { type: terms.financing.type } }) as ReusableTerms;

/**
 * An earlier letter's terms on top of these. Price, credit, names, quotes and whether something applies to the home stay
 * what they are here, and words or items somebody has already written here are not replaced.
 */
export function reusableTerms(from: ReusableTerms, onto: LoiTerms): LoiTerms {
  // Only the payer: what it costs depends on the home and its price.
  const cost = <T extends "escrow" | "hoaCertificate" | "hoaDocuments" | "hoaTransfer" | "retrofit" | "title" | "transferTax">(key: T) => {
    const { payer } = from[key];
    return { [key]: !payer || payer === "NONE" || onto[key].payer === "NONE" ? onto[key] : withPayer(onto[key], payer) };
  };
  // Rent, a tenant or a way of its own is about one home.
  const usual = ({ possession }: Pick<LoiTerms, "possession">) =>
    possession.type === "CLOSING" || possession.type === "LATER" || (possession.type === "RENT_BACK" && possession.cents === 0 && possession.paid === "ESCROW");
  const samePay = from.financing.type === onto.financing.type;
  return tidyTerms({
    ...onto,
    ...cost("escrow"), ...cost("hoaCertificate"), ...cost("hoaDocuments"), ...cost("hoaTransfer"), ...cost("retrofit"), ...cost("title"), ...cost("transferTax"),
    appraisalDays: samePay ? from.appraisalDays : onto.appraisalDays,
    closingDays: from.closingDays ?? onto.closingDays,
    costsNote: onto.costsNote || from.costsNote,
    disclosureDays: from.disclosureDays,
    excluded: onto.excluded || from.excluded,
    exclusions: onto.exclusions || from.exclusions,
    inspectionDays: from.inspectionDays,
    ...(onto.included.length ? {} : { included: from.included, itemsCharge: from.itemsCharge && paidBy(from.itemsCharge.payer) }),
    loanDays: samePay ? from.loanDays : onto.loanDays,
    possession: usual(from) && usual(onto) ? from.possession : onto.possession,
    special: onto.special || from.special,
    titleDays: from.titleDays,
  });
}

/* ------------------------------------------------------ Comparing ------------------------------------------------------ */

/**
 * The terms somebody changed. Not among them is what nobody can change, and a down payment that only keeps its share of
 * another price. Both must come from readTerms().
 */
export function changedKeys(before: LoiTerms, after: LoiTerms): LoiKey[] {
  const follows = { ...withPrice(before, after.price), deposit: after.deposit, price: before.price };
  return (Object.keys(EMPTY_TERMS) as (keyof LoiTerms)[]).filter((key): key is LoiKey => key !== "schemaVersion" && !sameValue(before[key], after[key]) && !sameValue(follows[key], after[key]));
}

/** Equal whatever order the parts were stored in: the database sorts the keys of what it keeps. */
export function sameValue(one: unknown, other: unknown): boolean {
  if (one === other) return true;
  if (typeof one !== "object" || typeof other !== "object" || !one || !other || Array.isArray(one) !== Array.isArray(other)) return false;
  const [keys, otherKeys] = [Object.keys(one), Object.keys(other)];
  return keys.length === otherKeys.length && keys.every((key) => key in other && sameValue((one as Bag)[key], (other as Bag)[key]));
}

/* ------------------------------------------------------ Checking ------------------------------------------------------ */

/** What is wrong with a term, by the field of it that has to change. Terms with a single field call it "value". */
export type LoiProblems = Partial<Record<LoiKey, Record<string, string>>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const isPhone = (value: string) => value.replace(/\D/g, "").length >= 7;
const NAMELESS = "Enter your legal name, or the company's.";
const UNREACHABLE = "Add an email or a phone number.";
/** What is wrong with the ways to reach somebody. `missing` is for those who have to leave one. */
const reachOf = ({ email, phone }: Pick<LoiContact, "email" | "phone">, missing?: string) => ({
  email: !email && !phone ? missing : email && !EMAIL.test(email) ? "This email address is not complete." : undefined,
  phone: phone && !isPhone(phone) ? "This phone number is too short." : undefined,
});
/** Characters the way people count them: an emoji is one. */
export const lengthOf = (text: string) => [...text.trim()].length;

/** What still keeps these terms from being sent, in words for the person who writes them. Empty when they are ready. */
export function checkTerms(terms: LoiTerms): LoiProblems {
  const { agent, agentFee, city, closingDays, credit, down, financing, included, lender, possession, price, warranty } = terms;
  const known = price ?? 0;
  const problems: LoiProblems = {};
  const wrong = (key: LoiKey, field: string, message: string | false | null | undefined | 0) => {
    if (message) (problems[key] ??= {})[field] ??= message;
  };
  const days = (key: LoiKey, value: number | null, name: string) => {
    wrong(key, "value", value !== null && (value < 1 || value > LOI_MAX_DAYS) && `Enter 1 to ${LOI_MAX_DAYS} days, or none.`);
    wrong(key, "value", value !== null && closingDays !== null && value > closingDays && `${name} ends after the closing (${closingDays} days).`);
  };
  const reach = (key: LoiKey, who: LoiContact, missing?: string) => {
    for (const [field, message] of Object.entries(reachOf(who, missing))) wrong(key, field, message);
  };
  const long = (key: LoiKey, field: string, text: string, most: number) => {
    const over = lengthOf(text) - most;
    wrong(key, field, over > 0 && `Shorten this by ${over === 1 ? "1 character" : `${over.toLocaleString("en-US")} characters`}.`);
  };

  wrong("price", "value", !price && "Enter a price.");

  if (financing.type !== "CASH") {
    wrong("down", "value", !down && "Enter the down payment.");
    wrong("down", "value", down && known > 0 && centsOf(down, known) >= known && "The down payment has to be less than the price. Choose cash to pay all of it.");
  }
  if (financing.type === "LOAN") {
    wrong("financing", "note", financing.loan === "OTHER" && !hasSomething(financing.note) && "Say what kind of loan it is.");
    long("financing", "note", financing.note, LOI_LONGEST.otherLoan);
    wrong("lender", "company", !hasSomething(`${lender?.name ?? ""}${lender?.company ?? ""}`) && "Name your lender.");
    reach("lender", lender ?? NO_CONTACT, "Add your lender's email or phone number.");
  }
  if (financing.type === "SELLER") {
    const { amortizationMonths, balloonMonth, interestOnly, note, rateBps, termMonths } = financing;
    wrong("financing", "rateBps", rateBps === null && "Enter the interest rate.");
    wrong("financing", "termMonths", !termMonths && "Enter how many years the loan runs.");
    if (!interestOnly) {
      wrong("financing", "amortizationMonths", !amortizationMonths && "Enter how many years the payments are spread over.");
      wrong("financing", "amortizationMonths", amortizationMonths && termMonths && amortizationMonths < termMonths && "The payments can't be spread over fewer years than the loan runs.");
    }
    wrong("financing", "balloonMonth", balloonMonth && termMonths && balloonMonth > termMonths && "The rest can't be due after the loan has ended.");
    long("financing", "note", note, LOI_LONGEST.loanNote);
  }
  if (credit) {
    wrong("credit", "cents", !credit.cents && "Enter the amount of the credit, or remove it.");
    wrong("credit", "cents", credit.cents && known > 0 && credit.cents > known && "The credit can't be more than the price.");
    long("credit", "note", credit.note, LOI_LONGEST.creditNote);
  }

  wrong("closingDays", "value", !closingDays && "Enter the days until closing.");
  wrong("closingDays", "value", closingDays && closingDays > LOI_MAX_CLOSING_DAYS && `Closing can be ${LOI_MAX_CLOSING_DAYS} days away at most.`);
  days("inspectionDays", terms.inspectionDays, "The inspection");
  days("appraisalDays", terms.appraisalDays, "The appraisal");
  days("loanDays", terms.loanDays, "The loan contingency");
  days("disclosureDays", terms.disclosureDays, "This review");
  days("titleDays", terms.titleDays, "This review");

  if (possession.type === "LATER" || possession.type === "RENT_BACK") {
    wrong("possession", "days", !possession.days && (possession.type === "LATER" ? "Enter how many days after closing." : "Enter how many days the seller stays."));
    wrong("possession", "days", possession.days && possession.days > LOI_MAX_DAYS && `Enter ${LOI_MAX_DAYS} days or less.`);
  }
  if (possession.type === "RENT_BACK") {
    wrong("possession", "cents", possession.cents === null && "Enter the rent, or 0 for none.");
    wrong("possession", "paid", (possession.paid === "DAILY" || possession.paid === "WEEKLY") && "Rent is paid once at closing or monthly.");
  }
  if (possession.type === "TENANT" || possession.type === "OTHER") {
    wrong("possession", "note", !hasSomething(possession.note) && "Say how the home is handed over.");
    long("possession", "note", possession.note, LOI_LONGEST.possession);
  }

  wrong("city", "value", !city && "Say whether the home is inside the City of Los Angeles.");
  for (const [key, company] of [["escrowCompany", terms.escrowCompany], ["titleCompany", terms.titleCompany]] as const) {
    if (!company) continue;
    wrong(key, "company", !hasSomething(`${company.name}${company.company}`) && "Enter a name, or remove the company.");
    reach(key, company);
  }
  if (warranty) {
    const { buyerCents, extras, maximumCents, payer, sellerCents } = warranty;
    wrong("warranty", "payer", !payer && "Choose who pays for the warranty.");
    wrong("warranty", "maximumCents", !maximumCents && "Enter the most it may cost.");
    wrong("warranty", "maximumCents", payer === "SPLIT" && maximumCents && (buyerCents ?? 0) + (sellerCents ?? 0) > maximumCents && "Together the shares are more than the most it may cost.");
    long("warranty", "extras", extras, LOI_LONGEST.extras);
  }
  for (const key of ["condition", "costsNote", "excluded", "exclusions", "saleConditions", "special", "vesting"] as const) long(key, "value", terms[key], LOI_LONGEST[key]);
  wrong("included", "value", included.some((item) => lengthOf(item) > LOI_LONGEST.item) && `Keep each thing to ${LOI_LONGEST.item} characters.`);
  wrong("included", "value", included.length > LOI_LONGEST.items && `Name ${LOI_LONGEST.items} things at most, or put some of them together.`);

  if (agent) {
    wrong("agent", "name", !hasSomething(agent.name) && "Enter your agent's name.");
    reach("agent", agent, "Add your agent's email or phone number.");
    wrong("agentFee", "amount", !agentFee?.amount && "Enter the commission, in percent or dollars.");
    wrong("agentFee", "amount", agentFee?.amount && known > 0 && centsOf(agentFee.amount, known) > known && "The commission can't be more than the price.");
    wrong("agentFee", "payer", !agentFee?.payer && "Choose who pays the agent.");
  }

  wrong("buyerName", "value", !hasSomething(terms.buyerName) && NAMELESS);
  reach("buyerContact", terms.buyerContact, UNREACHABLE);
  return problems;
}

/** The same for what a seller adds after both have agreed. */
export function checkSeller({ name, ...reach }: LoiSeller): Partial<Record<keyof LoiSeller, string>> {
  return { ...reachOf(reach, UNREACHABLE), name: name ? undefined : NAMELESS };
}
