import { LOI_RATES } from "@liber/validators/src/loi-money";
import {
  bpsOf, centsOf, changedKeys, LOI_LONGEST, LOI_MAX_CLOSING_DAYS, sameValue, type LoiAmount, type LoiContact, type LoiCost, type LoiFinancing, type LoiKey, type LoiPayer, type LoiPossession, type LoiRole, type LoiSeller, type LoiTerms,
} from "@liber/validators/src/loi-terms";
import { countOf, exactMoney, inSentence, listOf, shortMoney } from "../../lib/format";

/**
 * Every line a letter can have: what it is called, how it reads, whose word it is, and how it is changed. The page, the
 * editor, the list of changes, the server and the PDF all read this table, so a new term is one entry here and one key in
 * packages/validators/src/loi-terms.ts. The order is the order of the letter.
 */
type LoiField = {
  /** What it means, for whoever reads or changes it. Only where the label does not say. */
  about?: Hint;
  /** Only this side may change it. Most lines are open to both. */
  by?: LoiRole | ((terms: LoiTerms) => LoiRole | null);
  edit: LoiEdit;
  label: string;
  /** What it is called in a sentence, when that is not simply the label. */
  name?: string;
  /** Named under "Not discussed yet" while it says nothing. */
  open?: boolean;
  section: LoiSection;
  /** Whether the line makes sense next to the other terms. */
  when?: (terms: LoiTerms) => boolean;
  /** Null when it says nothing. On the page one of the two reads it, on paper anybody. */
  words: (terms: LoiTerms, reader?: LoiRole) => LoiWords | null;
};
type LoiWords = { note?: string; value: string };
export type LoiSection = "buyer" | "costs" | "dates" | "home" | "money" | "terms";
type Hint = string | ((role: LoiRole) => string);
/** What changes a line. `hint` is for whoever changes it, after what the line is about. */
export type LoiEdit =
  | { hint?: string; kind: "cost"; payers: LoiPayer[] }
  /** `none`: it can also have no days at all. */
  | { hint?: string; kind: "days"; max?: number; none?: boolean; tooMany?: string; usual: number[] }
  | { hint?: string; kind: "text"; max: number; placeholder?: string; rows?: number }
  | { hint?: string; kind: "agent" | "agentFee" | "city" | "company" | "contact" | "credit" | "death" | "down" | "financing" | "fixed" | "items" | "itemsCharge" | "lender" | "possession" | "price" | "ula" | "warranty" };

export const LOI_SECTIONS: { key: LoiSection; title: string }[] = [
  { key: "money", title: "Price and money" },
  { key: "dates", title: "Dates and contingencies" },
  { key: "costs", title: "Who pays what" },
  { key: "home", title: "The home" },
  { key: "terms", title: "Anything else" },
  { key: "buyer", title: "The buyer" },
];

const dollars = (cents: number) => exactMoney(cents / 100);
/** What LiberDoor works out is read in whole dollars: cents would pretend to be exact. They only show in sums somebody entered. */
export const wholeDollars = (cents: number) => Math.sign(cents) * Math.round(Math.abs(cents) / 100) * 100 || 0;
/** What an amount comes to at this price, in cents, the way it is read. */
export const amountAt = (amount: LoiAmount, price: number) => ("cents" in amount ? amount.cents : wholeDollars(centsOf(amount, price)));
/** "20%", "2.5%", "17.39%", "6.125%" */
export const percent = (bps: number) => `${Number((bps / 100).toFixed(3))}%`;
const joined = (...parts: (string | false | null | undefined | 0)[]) => parts.filter(Boolean).join(" · ") || undefined;
/** Longer answers are texts, not facts. They are not bold, on the page and on paper. */
export const isText = (value: string) => value.length > 42;
const text = (value: string): LoiWords | null => (value ? { value } : null);
const days = (value: number | null): LoiWords => ({ value: value ? countOf(value, "day") : "None" });

/** An amount as a share of the price: "20%", and for a sum to one decimal, "17.4%". Null for more than all of it, as while a price is being typed. */
export function shareOf(amount: LoiAmount, price: number) {
  if ("bps" in amount) return percent(amount.bps);
  return amount.cents > price ? null : percent(Math.round(bpsOf(amount, price) / 10) * 10);
}

/** "$230,000 · 20% of the price" */
function share(amount: LoiAmount | null, price: number | null): LoiWords | null {
  if (!amount) return null;
  if (!price) return { value: "bps" in amount ? percent(amount.bps) : dollars(amount.cents) };
  const part = shareOf(amount, price);
  return { note: part ? `${part} of the price` : undefined, value: dollars(amountAt(amount, price)) };
}

const PAYS: Record<LoiPayer, string> = { BUYER: "Buyer pays", NONE: "Does not apply", SELLER: "Seller pays", SPLIT: "Both pay half" };
/** Escrow companies charge each side a fee of its own; everything else is one bill. */
export const payerWords = (key: LoiKey, payer: LoiPayer) => (payer === "SPLIT" && key === "escrow" ? "Each pays their own" : PAYS[payer]);

function cost(key: LoiKey, { buyerCents, payer, sellerCents }: LoiCost): LoiWords | null {
  if (!payer) return null;
  const quotes = payer === "NONE" ? [] : [
    buyerCents !== null && payer !== "SELLER" && `buyer ${dollars(buyerCents)}`, sellerCents !== null && payer !== "BUYER" && `seller ${dollars(sellerCents)}`,
  ].filter(Boolean);
  const even = buyerCents === null || sellerCents === null || Math.abs(buyerCents - sellerCents) <= 1;
  return { note: quotes.length ? `Quoted: ${quotes.join(", ")}` : undefined, value: payer === "SPLIT" && !even && key !== "escrow" ? "Both pay" : payerWords(key, payer) };
}

function contact(who: LoiContact | null, more?: string): LoiWords | null {
  if (!who) return null;
  const value = [who.name, who.company].filter(Boolean).join(", ");
  const reach = joined(who.email, who.phone, more);
  return value ? { note: reach, value } : reach ? { value: reach } : null;
}

export const LOANS: Record<Extract<LoiFinancing, { type: "LOAN" }>["loan"], string> = {
  CONVENTIONAL: "Conventional loan", FHA: "FHA loan", OTHER: "Other loan", REHAB: "Renovation loan", VA: "VA loan",
};
/** Terms of a loan are written in years, and in months where they are not whole ones. */
export const years = (months: number) => (months % 12 ? countOf(months, "month") : countOf(months / 12, "year"));

function financing({ down, financing: how, price }: LoiTerms, reader?: LoiRole): LoiWords {
  if (how.type === "CASH") return { value: "Cash" };
  const rest = price && down ? price - amountAt(down, price) : 0;
  const loan = rest > 0 ? rest : null;
  if (how.type === "LOAN") {
    // "Other loan" says nothing where the buyer has given it a name.
    const named = how.loan === "OTHER" && how.note.length > 0 && how.note.length <= 40;
    return { note: joined(loan !== null && `Loan of ${dollars(loan)}`, !named && how.note), value: named ? how.note : LOANS[how.loan] };
  }
  const { amortizationMonths, balloonMonth, interestOnly, note, rateBps, termMonths } = how;
  return {
    note: joined(
      rateBps !== null && `${percent(rateBps)} interest`,
      termMonths && `for ${years(termMonths)}`,
      interestOnly ? "interest only" : amortizationMonths && `payments spread over ${years(amortizationMonths)}`,
      balloonMonth && `rest due after ${years(balloonMonth)}`,
      note,
    ),
    value: loan === null ? "Loan from the seller" : `${reader === "SELLER" ? "You lend" : "The seller lends"} ${dollars(loan)}`,
  };
}

const RENT: Record<Extract<LoiPossession, { type: "RENT_BACK" }>["paid"], string> = { DAILY: "a day", ESCROW: "in one sum at closing", MONTHLY: "a month", WEEKLY: "a week" };

function possession({ possession: how }: LoiTerms): LoiWords {
  switch (how.type) {
    case "CLOSING": return { value: "At closing" };
    case "LATER": return { value: how.days ? `${countOf(how.days, "day")} after closing` : "After closing" };
    case "RENT_BACK": return {
      note: how.cents === null ? undefined : how.cents === 0 ? "Without rent" : `Rent of ${dollars(how.cents)} ${RENT[how.paid]}`,
      value: how.days ? `Seller stays ${countOf(how.days, "day")} after closing` : "Seller stays after closing",
    };
    case "TENANT": return { note: joined(how.note, how.estoppel && "Tenant confirms the lease in writing"), value: "A tenant stays" };
    case "OTHER": return { value: how.note || "Another way" };
  }
}

function warranty({ warranty: plan }: LoiTerms): LoiWords | null {
  if (!plan) return null;
  const { buyerCents, company, extras, maximumCents, note, payer, sellerCents } = plan;
  const who = payer === "SPLIT" ? "Both pay" : payer ? PAYS[payer] : "Included";
  const shares = payer === "SPLIT" && buyerCents !== null && sellerCents !== null && `buyer ${dollars(buyerCents)}, seller ${dollars(sellerCents)}`;
  return { note: joined(shares, company, extras && `with ${inSentence(extras)}`, note), value: maximumCents ? `${who}, up to ${dollars(maximumCents)}` : who };
}

function agentFee({ agentFee: fee, price }: LoiTerms): LoiWords | null {
  if (!fee) return null;
  const amount = fee.amount && ("bps" in fee.amount ? `${percent(fee.amount.bps)}${price ? ` (${dollars(amountAt(fee.amount, price))})` : ""}` : dollars(fee.amount.cents));
  const payer = fee.payer && `paid by the ${fee.payer === "BUYER" ? "buyer" : "seller"}`;
  return amount ? { value: payer ? `${amount}, ${payer}` : amount } : payer ? { note: "See the note on costs", value: payer[0]!.toUpperCase() + payer.slice(1) } : null;
}

const CITY = { NO: "No", UNSURE: "Not sure", YES: "Yes" };
/** "$75,000 below asking". In dollars. */
export const toAsking = (price: number, asking: number, words = { at: "Your asking price", to: "asking" }) =>
  (price === asking ? words.at : `${exactMoney(Math.abs(price - asking))} ${price > asking ? "above" : "below"} ${words.to}`);

/** How a buyer pays is up to them, except for a loan the seller gives: about that both have a say. */
const whoeverLends = (terms: LoiTerms) => (terms.financing.type === "SELLER" ? null : "BUYER");
/** For something the buyer gets time for. */
const timeTo = (what: string) => (role: LoiRole) => `Time ${role === "BUYER" ? "" : "for the buyer "}to ${what}.`;
const ANYONE: LoiPayer[] = ["BUYER", "SELLER", "SPLIT"];
const ANYONE_OR_NONE: LoiPayer[] = [...ANYONE, "NONE"];

export const LOI_FIELDS: Record<LoiKey, LoiField> = {
  price: { edit: { kind: "price" }, label: "Price", section: "money", words: ({ price }) => (price ? { value: dollars(price) } : null) },
  financing: { by: whoeverLends, edit: { kind: "financing" }, label: "Financing", section: "money", words: financing },
  down: {
    by: whoeverLends, edit: { kind: "down" }, label: "Down payment", section: "money", when: (terms) => terms.financing.type !== "CASH", words: (terms) => share(terms.down, terms.price),
  },
  deposit: {
    about: "The same in every LOI. It goes to the escrow company soon after the contract, and counts toward the price.", edit: { kind: "fixed" }, label: "Deposit", section: "money",
    words: (terms) => share(terms.deposit, terms.price),
  },
  credit: {
    about: "Money the seller gives the buyer at closing, for example instead of a repair.", edit: { kind: "credit" }, label: "Seller credit", open: true, section: "money",
    words: ({ credit }) => (credit ? { note: credit.note || undefined, value: credit.cents ? dollars(credit.cents) : "No amount yet" } : null),
  },
  lender: { by: "BUYER", edit: { kind: "lender" }, label: "Lender", section: "money", when: (terms) => terms.financing.type === "LOAN", words: ({ lender }) => contact(lender) },

  closingDays: {
    about: "Days from the contract to the day the home changes hands.",
    edit: { kind: "days", max: LOI_MAX_CLOSING_DAYS, tooMany: `Closing can be ${LOI_MAX_CLOSING_DAYS} days away at most.`, usual: [21, 30, 45, 60] }, label: "Closing", section: "dates",
    words: ({ closingDays }) => (closingDays ? { value: `${countOf(closingDays, "day")} after the contract` } : null),
  },
  inspectionDays: {
    about: timeTo("have the home inspected, and to step back"), edit: { kind: "days", none: true, usual: [7, 10, 17] }, label: "Inspection contingency", section: "dates", words: (terms) => days(terms.inspectionDays),
  },
  appraisalDays: {
    about: timeTo("step back if the home is appraised below the price"), edit: { kind: "days", none: true, usual: [10, 17, 21] }, label: "Appraisal contingency", section: "dates", words: (terms) => days(terms.appraisalDays),
  },
  loanDays: {
    about: timeTo("get the loan approved, and to step back if it is not"), edit: { kind: "days", none: true, usual: [14, 17, 21] }, label: "Loan contingency", section: "dates",
    when: (terms) => terms.financing.type !== "CASH", words: (terms) => days(terms.loanDays),
  },
  disclosureDays: {
    about: timeTo("read what the seller has to disclose"), edit: { kind: "days", none: true, usual: [5, 7, 10] }, label: "Review of disclosures", section: "dates", words: (terms) => days(terms.disclosureDays),
  },
  titleDays: {
    about: timeTo("read who owns the home and what is owed on it"), edit: { kind: "days", none: true, usual: [5, 7, 10] }, label: "Review of the title report", section: "dates", words: (terms) => days(terms.titleDays),
  },
  possession: { about: "When the buyer gets the keys.", edit: { kind: "possession" }, label: "Possession", section: "dates", words: possession },

  escrow: {
    about: "The escrow company holds the money and the papers until the closing. In Los Angeles County each side usually pays its own fee.", edit: { kind: "cost", payers: ["SPLIT", "BUYER", "SELLER"] }, label: "Escrow fee", section: "costs",
    words: ({ escrow }) => cost("escrow", escrow),
  },
  title: {
    about: "One policy that protects the buyer against old claims on the home. Sellers usually pay for it in Los Angeles County.", edit: { kind: "cost", payers: ANYONE }, label: "Title insurance", section: "costs", words: ({ title }) => cost("title", title),
  },
  transferTax: {
    about: "A tax on the sale. Sellers usually pay it in Los Angeles County.", edit: { hint: "Where a city adds its own, enter both together.", kind: "cost", payers: ANYONE_OR_NONE }, label: "Transfer tax", open: true, section: "costs", words: ({ transferTax }) => cost("transferTax", transferTax),
  },
  city: {
    about: "The city has a transfer tax of its own, so the costs depend on it.", edit: { kind: "city" }, label: "Inside the City of Los Angeles", name: "whether the home is inside the City of Los Angeles", open: true, section: "costs", words: ({ city }) => (city ? { value: CITY[city] } : null),
  },
  ulaCents: {
    about: `The city takes it from the seller of a home above ${shortMoney(LOI_RATES.ula.low.above / 100)}.`, edit: { hint: "Leave it empty to go by the city's rates.", kind: "ula" }, label: "Measure ULA", name: "Measure ULA", section: "costs",
    when: ({ city, ulaCents }) => city === "YES" || ulaCents !== null, words: ({ ulaCents }) => (ulaCents === null ? null : { note: "Quoted: seller pays", value: dollars(ulaCents) }),
  },
  retrofit: {
    about: "What the law asks for before a sale, such as smoke and carbon monoxide alarms. Sellers usually pay.", edit: { kind: "cost", payers: ANYONE_OR_NONE }, label: "Required safety fixes", open: true, section: "costs", words: ({ retrofit }) => cost("retrofit", retrofit),
  },
  hoaDocuments: { about: "What the owners' association charges for its rules, budget and minutes, which the buyer gets to read.", edit: { kind: "cost", payers: ANYONE_OR_NONE }, label: "HOA documents", open: true, section: "costs", words: (terms) => cost("hoaDocuments", terms.hoaDocuments) },
  hoaCertificate: { about: "What the owners' association charges for saying in writing what is still owed on the home.", edit: { kind: "cost", payers: ANYONE_OR_NONE }, label: "HOA certificate", open: true, section: "costs", words: (terms) => cost("hoaCertificate", terms.hoaCertificate) },
  hoaTransfer: { about: "What the owners' association charges for putting the new owner on its books.", edit: { kind: "cost", payers: ANYONE_OR_NONE }, label: "HOA transfer fee", open: true, section: "costs", words: (terms) => cost("hoaTransfer", terms.hoaTransfer) },
  warranty: { about: "A plan that pays for repairs of appliances and systems in the first year.", edit: { kind: "warranty" }, label: "Home warranty", open: true, section: "costs", words: warranty },
  agentFee: { edit: { kind: "agentFee" }, label: "Buyer's agent commission", section: "costs", when: ({ agent }) => agent !== null, words: agentFee },
  escrowCompany: { edit: { kind: "company" }, label: "Escrow company", open: true, section: "costs", words: (terms) => contact(terms.escrowCompany) },
  titleCompany: { by: "BUYER", edit: { kind: "company" }, label: "Title company", open: true, section: "costs", words: (terms) => contact(terms.titleCompany) },
  costsNote: { edit: { kind: "text", max: LOI_LONGEST.costsNote }, label: "Note on costs", section: "costs", words: ({ costsNote }) => text(costsNote) },

  included: { edit: { kind: "items" }, label: "Stays in the home", name: "what stays in the home", open: true, section: "home", words: ({ included }) => (included.length ? { value: included.map((item, index) => (index ? inSentence(item) : item)).join(", ") } : null) },
  itemsCharge: { about: "What the buyer pays the seller for it, on top of the price.", edit: { kind: "itemsCharge" }, label: "Charge for what stays", name: "the charge for what stays", section: "home", when: ({ included }) => included.length > 0, words: ({ itemsCharge }) => (itemsCharge ? cost("itemsCharge", itemsCharge) : null) },
  excluded: { edit: { kind: "text", max: LOI_LONGEST.excluded, placeholder: "Chandelier in the dining room", rows: 2 }, label: "Does not stay", name: "what does not stay", section: "home", words: ({ excluded }) => text(excluded) },
  condition: { edit: { kind: "text", max: LOI_LONGEST.condition, placeholder: "Sold as it is. The seller repairs the leak in the garage." }, label: "Repairs and condition", name: "repairs", open: true, section: "home", words: ({ condition }) => text(condition) },
  saleConditions: { edit: { kind: "text", max: LOI_LONGEST.saleConditions, placeholder: "Only if the buyer's current home sells first." }, label: "Conditions of the sale", section: "home", words: ({ saleConditions }) => text(saleConditions) },
  death: {
    about: "California asks sellers to say whether somebody died in the home in the last three years.", by: "SELLER", edit: { hint: "The buyer sees that the answer is yours.", kind: "death" }, label: "Death on the property", name: "whether somebody died in the home", open: true, section: "home",
    words: ({ death }) => (death ? { note: death.fromSeller ? "The seller's answer" : "From an earlier version that does not say who answered", value: death.answer === "YES" ? "Yes" : "No" } : null),
  },

  special: { edit: { kind: "text", max: LOI_LONGEST.special, rows: 5 }, label: "Special terms", section: "terms", words: ({ special }) => text(special) },
  exclusions: { edit: { hint: "What you leave for the contract.", kind: "text", max: LOI_LONGEST.exclusions }, label: "Not part of this LOI", name: "what is not part of this LOI", section: "terms", words: ({ exclusions }) => text(exclusions) },

  buyerName: { by: "BUYER", edit: { hint: "The person or the company that will own the home.", kind: "text", max: 200, rows: 1 }, label: "Legal name", section: "buyer", words: ({ buyerName }) => text(buyerName) },
  buyerContact: { by: "BUYER", edit: { kind: "contact" }, label: "Contact", section: "buyer", words: ({ buyerContact }) => contact(buyerContact) },
  vesting: { by: "BUYER", edit: { hint: "How you will hold the title, for example as joint tenants.", kind: "text", max: LOI_LONGEST.vesting, rows: 2 }, label: "Vesting", section: "buyer", words: ({ vesting }) => text(vesting) },
  agent: { by: "BUYER", edit: { kind: "agent" }, label: "Agent", name: "the buyer's agent", section: "buyer", words: ({ agent }) => (agent ? contact(agent, agent.license && `License ${agent.license}`) : { value: "None" }) },
};
export const LOI_KEYS = Object.keys(LOI_FIELDS) as LoiKey[];

/** Whether this side may change the line of a version that says `terms`. */
export function mayChange(key: LoiKey, role: LoiRole, terms: LoiTerms) {
  const { by } = LOI_FIELDS[key];
  return ((typeof by === "function" ? by(terms) : by) ?? role) === role;
}
/** What a line means, for whoever reads it. */
export function aboutLine(key: LoiKey, role: LoiRole) {
  const { about } = LOI_FIELDS[key];
  return typeof about === "function" ? about(role) : about;
}
/** The same for whoever writes it, with what to mind there. */
export const hintFor = (key: LoiKey, role: LoiRole) => [aboutLine(key, role), LOI_FIELDS[key].edit.hint].filter(Boolean).join(" ") || undefined;
/** Extras that can go again with one press. A text goes when somebody empties it. */
const REMOVABLE: LoiKey[] = ["credit", "death", "escrowCompany", "itemsCharge", "titleCompany", "ulaCents", "warranty"];
export const canGo = (key: LoiKey, terms: LoiTerms) => REMOVABLE.includes(key) && LOI_FIELDS[key].words(terms) !== null;
/** In the middle of a sentence: "price", "HOA documents", "what stays in the home". */
export const nameOf = (key: LoiKey) => LOI_FIELDS[key].name ?? inSentence(LOI_FIELDS[key].label);

/**
 * What nobody has settled yet, in sentences: "Home warranty and repairs." Whether somebody died in the home does not stand among
 * them: without a word on why it is asked, it reads as a hint that somebody did. `name` is the seller's first name for a buyer.
 */
export function openWords(open: LoiKey[], seller: string) {
  const names = listOf(open.filter((key) => key !== "death").map(nameOf));
  return [
    ...(names ? [`${names.charAt(0).toUpperCase()}${names.slice(1)}.`] : []),
    ...(open.includes("death") ? [`${LOI_FIELDS.death.about as string} ${seller} ${seller === "You" ? "haven't" : "hasn't"} said anything about it yet.`] : []),
  ];
}

/** A line of the letter as it is read. `was` is what the version before said, whenever it read differently. */
export type LoiRow = LoiWords & {
  /** Somebody changed it. Without this it only follows another change, like a deposit that is 3% of a new price. */
  changed: boolean;
  /** The version before had it. */
  gone?: boolean;
  key: LoiKey;
  label: string;
  was?: string;
};
export type LoiPart = { key: LoiSection; rows: LoiRow[]; title: string };

/** What a letter says, part by part, next to the version before. Fees of an HOA the home does not have are left out. */
export function readLetter(terms: LoiTerms, before: LoiTerms | null = null, reader?: LoiRole): LoiPart[] {
  const changed = before ? changedKeys(before, terms) : [];
  return LOI_SECTIONS.map(({ key: section, title }) => ({
    key: section,
    rows: LOI_KEYS.filter((key) => LOI_FIELDS[key].section === section).flatMap((key): LoiRow[] => {
      const { label } = LOI_FIELDS[key];
      const now = wordsOf(key, terms, reader);
      const was = before && wordsOf(key, before, reader);
      const isChanged = changed.includes(key) && (now !== null || was !== null);
      if (!isChanged && (!now || isMoot(key, terms))) return [];
      return [{ ...(now ?? { gone: true, value: "No longer in the LOI" }), changed: isChanged, key, label, ...(before && !sameValue(now, was) ? { was: difference(now, was) } : {}) }];
    }),
    title,
  })).filter(({ rows }) => rows.length > 0);
}

/** Who sells. It reads like a line of the letter and is none: the seller adds it once both have agreed. */
export type SellerRow = { key: "sellerContact" | "sellerName"; label: string; value: string };
export const sellerRows = ({ email, name, phone }: LoiSeller): SellerRow[] => [
  { key: "sellerName", label: LOI_FIELDS.buyerName.label, value: name }, { key: "sellerContact", label: LOI_FIELDS.buyerContact.label, value: joined(email, phone) ?? "" },
];

/** Null when the line says nothing, or means nothing next to the other terms. */
const wordsOf = (key: LoiKey, terms: LoiTerms, reader?: LoiRole) => (LOI_FIELDS[key].when?.(terms) === false ? null : LOI_FIELDS[key].words(terms, reader));
/** A fee of an HOA the home does not have. */
export const isMoot = (key: LoiKey, terms: LoiTerms) => (key === "hoaCertificate" || key === "hoaDocuments" || key === "hoaTransfer") && terms[key].payer === "NONE";
const difference = (now: LoiWords | null, was: LoiWords | null) => (!was ? "not discussed" : now?.value === was.value ? was.note ?? "without a note" : was.value);

/** What two people usually settle and nobody has mentioned. A line that was just taken out stands above, with those words. */
export const openPoints = (terms: LoiTerms, before: LoiTerms | null = null) =>
  LOI_KEYS.filter((key) => LOI_FIELDS[key].open && LOI_FIELDS[key].when?.(terms) !== false && !LOI_FIELDS[key].words(terms) && !(before && wordsOf(key, before)));
