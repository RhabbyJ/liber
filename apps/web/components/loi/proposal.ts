import {
  changedKeys, checkTerms, EMPTY_TERMS, nextTerms, sameValue, withPrice, type LoiKey, type LoiProblems, type LoiRole, type LoiTerms,
} from "@liber/validators/src/loi-terms";
import { isMoot, LOI_FIELDS, LOI_KEYS, LOI_SECTIONS, mayChange, readLetter, type LoiRow, type LoiSection } from "./fields";

// How one side turns a letter into its next version. The page shows with these functions what the server will send with them.

/**
 * What this side's version says. Lines that are not theirs to change stay as they were, and a down payment they cannot
 * change follows the price. `base` is the version before, or null for the buyer's first letter.
 */
export function proposalOf(base: LoiTerms | null, wanted: LoiTerms, role: LoiRole): LoiTerms {
  const before = base ?? EMPTY_TERMS;
  const same = withPrice(before, wanted.price);
  const terms = Object.assign({ ...wanted }, ...LOI_KEYS.filter((key) => !mayChange(key, role, before)).map((key) => ({ [key]: same[key] }))) as LoiTerms;
  // Sellers can change what they lend at, not how the buyer pays.
  if (role === "SELLER" && terms.financing.type !== before.financing.type) terms.financing = before.financing;
  if (role === "SELLER" && terms.death && !sameValue(terms.death, before.death)) terms.death = { answer: terms.death.answer, fromSeller: true };
  return nextTerms(terms);
}

/** The lines somebody changed, in the order of the letter. */
export function changesOf(before: LoiTerms, after: LoiTerms): LoiKey[] {
  const changed = changedKeys(before, after);
  return LOI_KEYS.filter((key) => changed.includes(key));
}

/** What still keeps the letter from being sent, as far as this side can do something about it. */
export function problemsOf(base: LoiTerms | null, terms: LoiTerms, role: LoiRole): LoiProblems {
  const before = base ?? terms;
  return Object.fromEntries(Object.entries(checkTerms(terms)).filter(([key]) => mayChange(key as LoiKey, role, before)));
}

/** What somebody had changed in an older version, on top of the newer one that came in between. */
export function carriedOver({ base, draft, newer, role }: { base: LoiTerms; draft: LoiTerms; newer: LoiTerms; role: LoiRole }): LoiTerms {
  const changed = changedKeys(base, draft);
  // What a buyer puts down is theirs to say, also when it happens to be the same share as before.
  if (role === "BUYER" && !changed.includes("down") && !sameValue(base.down, draft.down)) changed.push("down");
  return proposalOf(newer, Object.assign({ ...newer }, ...changed.map((key) => ({ [key]: draft[key] }))) as LoiTerms, role);
}

/** A part of a letter while somebody writes it. `rows` with an empty value still have to be filled in; `more` could be added. */
type WritingPart = { key: LoiSection; more: LoiKey[]; rows: LoiRow[]; title: string };

const HOA: LoiKey[] = ["hoaCertificate", "hoaDocuments", "hoaTransfer"];

export function partsToWrite(base: LoiTerms | null, terms: LoiTerms, role: LoiRole): WritingPart[] {
  const written = readLetter(terms, base, role);
  const missing = problemsOf(base, terms, role);
  return LOI_SECTIONS.map(({ key: section, title }) => {
    const rows = written.find(({ key }) => key === section)?.rows ?? [];
    const silent = LOI_KEYS.filter((key) => {
      const { edit, section: own, when } = LOI_FIELDS[key];
      return own === section && edit.kind !== "fixed" && when?.(terms) !== false && mayChange(key, role, base ?? terms) && !rows.some((row) => row.key === key);
    });
    const empty = silent.filter((key) => missing[key]).map((key): LoiRow => ({ changed: false, key, label: LOI_FIELDS[key].label, value: "" }));
    // A home that seems to have no HOA gets one way in, not three.
    const noHoa = HOA.every((key) => isMoot(key, terms));
    const more = silent.filter((key) => !missing[key] && !(noHoa && key !== "hoaDocuments" && HOA.includes(key)));
    return { key: section, more, rows: [...rows, ...empty].sort((one, other) => LOI_KEYS.indexOf(one.key) - LOI_KEYS.indexOf(other.key)), title };
  });
}

/** Takes a change back, with whatever had come along with it. */
export function undone(base: LoiTerms, terms: LoiTerms, key: LoiKey): LoiTerms {
  const together: Partial<Record<LoiKey, LoiKey[]>> = {
    agent: ["agentFee"],
    financing: terms.financing.type === base.financing.type ? [] : ["appraisalDays", "down", "lender", "loanDays"],
    included: ["itemsCharge"],
  };
  return Object.assign({ ...terms }, ...[key, ...(together[key] ?? [])].map((one) => ({ [one]: base[one] }))) as LoiTerms;
}
