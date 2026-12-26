import type { HomeStatus } from "../server/homes/status";
import { dayName } from "./format";

/** What buyers want to see and the seller has not added yet. It holds nothing up. */
export type MissingPart = "photos" | "price";
export type HomeStep = { href: string; label: string };

export const homeHref = (homeId: string, part?: string) => `/seller/properties/${homeId}/edit${part ? `#${part}` : ""}`;
/** The buyers who fit it. */
export const buyersHref = (homeId: string) => `/?home=${encodeURIComponent(homeId)}`;
/** The letters of intent that came in for it. */
export const lettersHref = (homeId: string) => `/negotiations?home=${encodeURIComponent(homeId)}`;

/** Where a home stands, in words. */
export function statusText(status: HomeStatus): { text: string; tone?: "bad" | "good" | "wait" } {
  switch (status.kind) {
    case "ARCHIVED": return { text: "Archived" };
    case "NEEDS_DETAILS": return { text: "No address yet" };
    case "NEEDS_PROOF": return { text: "Ownership not confirmed yet" };
    case "IN_REVIEW": return { text: `In review since ${dayName(status.since).replace(/^(Today|Yesterday)$/, (day) => day.toLowerCase())}`, tone: "wait" };
    case "REJECTED": return { text: "Not verified", tone: "bad" };
    case "READY": return { text: "Ready", tone: "good" };
  }
}

type Home = {
  homeId: string;
  missing: MissingPart[];
  /** The seller may look for buyers. */
  search: boolean;
  status: HomeStatus;
  /** Letters of intent that wait for the seller's answer. */
  yourTurn?: number;
};

/**
 * The one thing to do next. What takes seconds comes first, then what somebody else needs days for. Null while there is
 * nothing to do but wait.
 */
export function nextStep({ homeId, missing, search, status, yourTurn = 0 }: Home): HomeStep | null {
  const step = (label: string, part: string) => ({ href: homeHref(homeId, part), label });
  if (status.kind === "ARCHIVED") return null;
  if (status.kind === "NEEDS_DETAILS") return step("Add the address", "details");
  if (status.kind === "REJECTED") return step("Fix it", "ownership");
  // An answer has a deadline; more buyers do not.
  if (status.kind === "READY" && search && yourTurn) return { href: lettersHref(homeId), label: yourTurn === 1 ? "Answer the LOI" : `Answer ${yourTurn} LOIs` };
  if (status.kind === "READY" && search) return { href: buyersHref(homeId), label: "Find buyers" };
  if (missing.includes("price")) return step("Add the price", "price");
  if (status.kind === "NEEDS_PROOF") return step("Confirm you own it", "ownership");
  return missing.includes("photos") ? step("Add photos", "photos") : null;
}
