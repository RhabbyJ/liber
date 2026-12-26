import type { Badge, Financing, Timeline } from "@liber/validators";
import type { DealState } from "./deal-text";
import type { MatchLine, Wishes } from "./match";
import type { Person } from "./person";

export type BuyerBadge = {
  expiresAt: string | null;
  /** Granted without evidence while the team tests. Always labelled. */
  isTest: boolean;
  type: Badge;
};

/** A buyer as approved sellers see them. Whoever gets one may see it: the server checks before it builds one. */
export type BuyerFacts = {
  /** The day the buyer was last here or saved the profile, never the hour: that would tell who has seen a message and not answered. */
  activeAt: string;
  badges: BuyerBadge[];
  /** The buyer's own words. */
  bio: string | null;
  downPayment: number | null;
  financing: Financing | null;
  /** The profile's id, never the account's. */
  id: string;
  person: Person;
  timeline: Timeline | null;
  wishes: Wishes;
};

/** A buyer in a list, with what the seller who looks did and may know about them. */
export type BuyerCardFacts = BuyerFacts & {
  /** When any of this seller's marks on the buyer last changed: a browser that did something later knows better. */
  changedAt?: string | null;
  /** The seller's invites to this buyer that are waiting, open, on hold or declined. `href` leads to the chat. */
  invited: { homeId: string; homeName: string; href: string; state: DealState }[];
  /** Published within the last week, and this seller has not opened it yet. */
  isNew: boolean;
  /** How the seller's home compares, line by line, when the search knows the home. */
  match: MatchLine[] | null;
  /** The seller's private note. */
  note: string | null;
  saved: boolean;
  /** When the buyer changed what they look for or came back from a pause, if that was after this seller last opened them. */
  updatedAt?: string | null;
  viewedAt: string | null;
  /** What they saw at their last visit, where it is another one now: the highest price, and by name the places added since. */
  was?: { areas: string[]; budgetMax: number | null } | null;
};
