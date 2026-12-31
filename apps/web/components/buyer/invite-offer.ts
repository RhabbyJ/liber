import type { DealState } from "../../lib/deal-text";
import { date, listOf } from "../../lib/format";
import { turnedDown } from "../../lib/invite-next";
import { fitCount } from "../../lib/match";
import { nextStep, type HomeStep } from "../../lib/property-steps";
import type { HomeStatus } from "../../server/homes/status";
import type { BuyerPage, PageDeal, PageHome } from "../../server/buyers/buyer-page";
import type { InvitesLeft } from "../../server/invites/limits";

type Ended = Extract<DealState, { kind: "ended" }>;

/** What a seller can do about this buyer with the chosen home. Exactly one of these, so the page never offers two things. */
export type InviteOffer =
  | { kind: "add-home" }
  /** Something is open for this home already. */
  | { deal: PageDeal; kind: "open" }
  /** The buyer paused. Whoever is still dealing with them can read on, but not send another invite. */
  | { kind: "away" }
  | { kind: "not-ready"; status: HomeStatus | null }
  /** As many went out as one can send in a day, or as the plan has. */
  | { kind: "none-left"; limit: InvitesLeft }
  /** `before`: how an earlier invite for the same home ended. */
  | { before: Ended | null; kind: "invite" };

export function inviteOffer({ deals, listed, noneLeft }: Pick<BuyerPage, "deals" | "listed" | "noneLeft">, home: Pick<PageHome, "facts" | "ready" | "status"> | null): InviteOffer {
  if (!home) return { kind: "add-home" };
  const deal = deals.find(({ homeId }) => homeId === home.facts.id);
  if (deal && deal.state.kind !== "ended") return { deal, kind: "open" };
  if (!listed) return { kind: "away" };
  if (!home.ready) return { kind: "not-ready", status: home.status };
  if (noneLeft) return { kind: "none-left", limit: noneLeft };
  return { before: deal?.state.kind === "ended" ? deal.state : null, kind: "invite" };
}

const missesOf = ({ lines }: Pick<PageHome, "lines">) => { const { fits, unknown, wishes } = fitCount(lines); return wishes - fits - unknown; };

/**
 * A home of the seller's that suits this buyer clearly better than the chosen one: a wish or none that it misses, fewer
 * than the other, and at least as many it is known to meet. Only one they can invite to, and that was never offered.
 */
export function otherHome({ deals, homes }: Pick<BuyerPage, "deals" | "homes">, home: PageHome | null) {
  if (!home) return null;
  return homes.find((one) => one.ready && !deals.some(({ homeId }) => homeId === one.facts.id)
    && missesOf(one) <= 1 && missesOf(one) < missesOf(home) && fitCount(one.lines).fits >= fitCount(home.lines).fits) ?? null;
}

/** What is still open with this buyer, for any home. */
export const openDeals = (deals: PageDeal[]) => deals.filter(({ state }) => state.kind !== "ended");

/** What is worth knowing about the seller's other homes before inviting to this one: what is open, what the buyer is still interested in, and then what they turned down. */
export function otherDeals(deals: PageDeal[], homeId: string | null) {
  const others = deals.filter((deal) => deal.homeId !== homeId);
  return [...openDeals(others), ...others.filter(({ state }) => state.kind === "ended" && state.interestedAt), ...others.filter(({ state }) => turnedDown(state))];
}

/** "Maya declined this home on Dec 12.", or that she has taken it back. */
export function beforeText({ at, interestedAt, reason }: Ended, name: string) {
  if (interestedAt) return `${name} is still interested in this home.`;
  const day = `on ${date(at)}`;
  switch (reason) {
    case "DECLINED": return `${name} declined this home ${day}.`;
    case "EXPIRED": return `Your last invite for this home expired ${day} without a reply.`;
    case "WITHDRAWN_BY_YOU": return `You withdrew your last invite for this home ${day}.`;
    default: return `Your last chat about this home ended ${day}.`;
  }
}

/**
 * Why nobody can be invited to this home yet, and what to do about it, in the words of the list of homes. There is no
 * action while the only thing to do is wait.
 */
export function notReadyText(status: HomeStatus | null, name: string): { action: string | null; text: string } {
  return { action: status && (stepFor("", status)?.label ?? null), text: whyNot(status, name) };
}

const stepFor = (homeId: string, status: HomeStatus) => nextStep({ homeId, missing: [], search: false, status });

/** The way to do it, and from there `back` to where somebody was about to invite. */
export function makeReady(homeId: string, status: HomeStatus | null, back: string): HomeStep | null {
  const step = status && stepFor(homeId, status);
  return step && { ...step, href: step.href.replace("#", `?next=${encodeURIComponent(back)}#`) };
}

function whyNot(status: HomeStatus | null, name: string) {
  switch (status?.kind) {
    case "NEEDS_DETAILS": return `Add the address first. Once this home is verified, you can invite ${name}.`;
    case "NEEDS_PROOF": return `Verify this home first. Then you can invite ${name}.`;
    case "IN_REVIEW": return `We're checking the papers for this home. You can invite ${name} as soon as that is done.`;
    case "REJECTED": return `The papers for this home weren't accepted. Send new ones. Once we've checked them, you can invite ${name}.`;
    default: return `This home isn't ready for invites yet, so you can't invite ${name} to it.`;
  }
}

const NAMES: Partial<Record<PageHome["lines"][number]["key"], string>> = {
  area: "location", baths: "bathrooms", beds: "bedrooms", budget: "price", condition: "condition", lot: "lot size", must: "features", size: "size", type: "home type", year: "year built",
};

/** "size and year built": what the seller has not said about the home, so nobody knows whether it fits. */
export const notStated = (lines: PageHome["lines"]) => listOf(lines.flatMap(({ key, result }) => (result === "unknown" && NAMES[key]) || []));
