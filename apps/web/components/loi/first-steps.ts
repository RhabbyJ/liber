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
