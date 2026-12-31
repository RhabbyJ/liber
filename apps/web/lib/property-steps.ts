import type { AgreedState } from "../components/loi/types";
import type { HomeStatus } from "../server/homes/status";
import { dayName, listOf } from "./format";

/** What buyers want to see and the seller has not added yet. It holds nothing up. */
export type MissingPart = "photos" | "price";
export type HomeStep = { href: string; label: string };
/** A buyer the seller has agreed on terms with, and how far the two have come. */
export type Agreement = { href: string; name: string; state: AgreedState };

/** A buyer who waits for the seller in a chat: for a tour time, or for an answer. */
export type Asking = { href: string; name: string; tour: boolean };

export const homeHref = (homeId: string, part?: string) => `/seller/properties/${homeId}/edit${part ? `#${part}` : ""}`;
/** The buyers who fit it. */
export const buyersHref = (homeId: string) => `/?home=${encodeURIComponent(homeId)}`;
/** The invites and chats about it. */
export const invitesHref = (homeId: string) => `/seller/invites?home=${encodeURIComponent(homeId)}`;
/** The letters of intent that came in for it. */
export const lettersHref = (homeId: string) => `/negotiations?home=${encodeURIComponent(homeId)}`;

/** Where a home stands, in words. */
export function statusText(status: HomeStatus): { text: string; tone?: "bad" | "good" | "wait" } {
  switch (status.kind) {
    case "ARCHIVED": return { text: status.sold ? "Sold" : "Archived" };
    case "NEEDS_DETAILS": return { text: "No address yet" };
    case "NEEDS_PROOF": return { text: "Not verified yet" };
    case "IN_REVIEW": return { text: `In review since ${dayName(status.since).replace(/^(Today|Yesterday)$/, (day) => day.toLowerCase())}`, tone: "wait" };
    case "REJECTED": return { text: "Not verified", tone: "bad" };
    case "READY": return { text: "Ready", tone: "good" };
  }
}

const FURTHEST_FIRST: AgreedState[] = ["sold", "contract", "aligned"];
/** The buyers who have come the furthest with a home, when there are any. */
function furthest(agreed: Agreement[]) {
  const state = FURTHEST_FIRST.find((one) => agreed.some((agreement) => agreement.state === one));
  return state ? { state, with: agreed.filter((agreement) => agreement.state === state) } : null;
}

/** What says more about a home than that it is ready: with whom its seller has agreed on terms, and what came of it. */
export function agreedText(agreed: Agreement[]): string | null {
  const far = furthest(agreed);
  if (!far) return null;
  const names = listOf(far.with.map(({ name }) => name));
  return far.state === "sold" ? `${names} ${far.with.length === 1 ? "says" : "say"} the sale has closed` : `${far.state === "contract" ? "Under contract" : "Terms aligned"} with ${names}`;
}

const toAgreed = (homeId: string, far: NonNullable<ReturnType<typeof furthest>>): HomeStep =>
  ({ href: far.with.length === 1 ? far.with[0]!.href : lettersHref(homeId), label: far.state === "sold" ? "Confirm the sale" : "See what's next" });

type Home = {
  agreed?: Agreement[];
  asks?: Asking[];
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
export function nextStep({ agreed = [], asks = [], homeId, missing, search, status, yourTurn = 0 }: Home): HomeStep | null {
  const step = (label: string, part: string) => ({ href: homeHref(homeId, part), label });
  if (status.kind === "ARCHIVED") return null;
  if (status.kind === "NEEDS_DETAILS") return step("Add the address", "details");
  if (status.kind === "REJECTED") return step("Fix it", "ownership");
  const far = status.kind === "READY" && search ? furthest(agreed) : null;
  // A contract comes before anybody else's letter. Apart from that an answer has a deadline, and more buyers do not.
  if (far && far.state !== "aligned") return toAgreed(homeId, far);
  if (status.kind === "READY" && search && yourTurn) return { href: lettersHref(homeId), label: yourTurn === 1 ? "Answer the LOI" : `Answer ${yourTurn} LOIs` };
  if (far) return toAgreed(homeId, far);
  const [one, ...others] = asks;
  if (one && status.kind === "READY" && search) return others.length ? { href: invitesHref(homeId), label: `Answer ${asks.length} buyers` } : { href: one.href, label: one.tour ? "Pick a tour time" : `Answer ${one.name}` };
  if (status.kind === "READY" && search) return { href: buyersHref(homeId), label: "Find buyers" };
  if (missing.includes("price")) return step("Add the price", "price");
  if (status.kind === "NEEDS_PROOF") return step("Verify this home", "ownership");
  return missing.includes("photos") ? step("Add photos", "photos") : null;
}
