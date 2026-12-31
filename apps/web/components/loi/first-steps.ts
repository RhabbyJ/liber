import type { LoiKey } from "@liber/validators/src/loi-terms";

/**
 * What a first letter asks. Everything else has a usual answer already, who pays what included, and can be changed at the
 * end. What has none must stand here: see the test.
 */
export const STEPS: { key: string; lines: LoiKey[] }[] = [
  { key: "price", lines: ["price", "city"] },
  { key: "payment", lines: ["financing", "down", "lender"] },
  { key: "time", lines: ["closingDays", "inspectionDays", "appraisalDays", "loanDays"] },
  { key: "buyer", lines: ["buyerName", "buyerContact", "agent", "agentFee"] },
];

/** Where somebody has left the letter they wrote last. The usual answers of a question are there before they have looked at them, so the letter itself can't tell. */
const LEFT = "loi-step";
export function leftAt(letterId: string) {
  try {
    const [id, step] = localStorage.getItem(LEFT)?.split(" ") ?? [];
    return id === letterId ? step ?? null : null;
  } catch { return null; }
}
/** Discarded, it begins again with the first question, under the same id. */
export function forgetLeft() {
  try { localStorage.removeItem(LEFT); } catch { /* Nothing was noted either. */ }
}
export function leaveAt(letterId: string, step: string) {
  try { localStorage.setItem(LEFT, `${letterId} ${step}`); } catch { /* Then they begin where something is missing. */ }
}
