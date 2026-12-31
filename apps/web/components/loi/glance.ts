import { firstTerms, type LoiKey, type LoiRole, type LoiTerms } from "@liber/validators/src/loi-terms";
import { countOf, listOf } from "../../lib/format";
import { LOI_FIELDS, readLetter, shareOf, type LoiRow } from "./fields";

/** The few facts people weigh letters by, in words. The same ones on top of a letter, in a list and side by side. */
export type Glance = {
  /** "45 days". Null while nobody has said it. */
  closing: string | null;
  /** What the sale depends on besides, in the words of the letter. */
  condition: string | null;
  contingencies: string[];
  credit: string | null;
  /** "Cash", "Conventional loan, 20% down" */
  paying: string;
  /** Null when the home changes hands at closing, like almost always. */
  possession: string | null;
};

const CONTINGENCIES = [["Inspection", "inspectionDays"], ["Appraisal", "appraisalDays"], ["Loan", "loanDays"]] as const;

/** `reader` is who it is for, or nobody in particular. */
export function glanceAt(terms: LoiTerms, reader?: LoiRole): Glance {
  const { closingDays, credit, down, financing, possession, price, saleConditions } = terms;
  const { value } = LOI_FIELDS.financing.words(terms, reader)!;
  const share = financing.type !== "CASH" && down && price ? shareOf(down, price) : null;
  return {
    closing: closingDays ? countOf(closingDays, "day") : null,
    condition: saleConditions || null,
    contingencies: CONTINGENCIES.flatMap(([label, key]) => (terms[key] ? [`${label} ${countOf(terms[key], "day")}`] : [])),
    credit: credit?.cents ? LOI_FIELDS.credit.words(terms)!.value : null,
    paying: share ? `${value}, ${share} down` : value,
    possession: possession.type === "CLOSING" ? null : LOI_FIELDS.possession.words(terms)!.value,
  };
}

/** The same in one line: "Conventional loan, 20% down", "Closes in 30 days", "3 contingencies, with a condition". */
export function glanceLine({ closing, condition, contingencies, paying }: Glance) {
  const count = contingencies.length ? countOf(contingencies.length, "contingency", "contingencies") : "No contingencies";
  return [paying, ...(closing ? [`Closes in ${closing}`] : []), condition ? `${count}, ${contingencies.length ? "with" : "but"} a condition` : count];
}

/** Said in the first lines, or about the buyer, who knows it. */
const SAID: LoiKey[] = ["agent", "appraisalDays", "buyerContact", "buyerName", "city", "closingDays", "down", "financing", "inspectionDays", "lender", "loanDays", "price"];

/** A first letter for its buyer, who is about to submit it: what it is about, and every answer that is not the usual one. */
export function firstLetterInShort(terms: LoiTerms): LoiRow[] {
  const { closing, contingencies, paying } = glanceAt(terms, "BUYER");
  const usual = firstTerms({
    downPayment: null, financing: terms.financing.type === "CASH" ? "CASH" : "CONVENTIONAL", hoaMonthly: terms.hoaDocuments.payer === "NONE" ? null : 1, price: terms.price && terms.price / 100,
  });
  const line = (key: LoiKey, label: string, value: string): LoiRow => ({ changed: false, key, label, value });
  return [
    line("price", "Price", LOI_FIELDS.price.words(terms)?.value ?? "Not said"),
    line("financing", "Financing", paying),
    line("closingDays", "Closing", closing ?? "Not said"),
    line("inspectionDays", "Contingencies", contingencies.join("\n") || "None"),
    ...readLetter(terms, usual, "BUYER").flatMap(({ rows }) => rows).filter(({ changed, gone, key }) => changed && !gone && !SAID.includes(key))
      .map(({ key, label, note, value }) => ({ ...line(key, label, value), note })),
  ];
}

/** Whoever has a contract should not agree with somebody else by the way. */
export const contractText = ({ contractWith, selling }: { contractWith: string[]; selling: boolean }) =>
  (contractWith.length ? `There is already a contract ${selling ? `with ${listOf(contractWith)} for this home` : `for ${listOf(contractWith)}`}.` : null);
