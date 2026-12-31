import type { SearchQuery } from "@liber/validators";
import type { BuyerBadge, BuyerCardFacts } from "./buyer-facts";
import type { Pin } from "./map-pins";
import type { Wishes } from "./match";
import type { Person } from "./person";
import type { DemandCurve } from "./search-curve";
import type { Fit } from "./search-text";

/**
 * A buyer for people who may not open profiles yet: a first name, a rounded budget and what the home has to have.
 * Nothing in it leads to a person, so it has no id and is no link.
 */
export type PreviewFacts = {
  badges: BuyerBadge[];
  fit: Fit | null;
  person: Pick<Person, "color" | "name">;
  wishes: Omit<Wishes, "areas"> & { areas: { name: string; slug: string }[] };
};

/** A guest gets an idea, not a directory. */
export const GUEST_CARDS = 4;
/** How many different buyers one seller gets to see in a day: plenty for a home, too few to copy the directory. */
export const SHOWN_A_DAY = 500;
/** Fewer than this have nothing in common that would not say something about one of them. */
export const CROWD = 5;

/** What one search found, as the server sends it. */
export type SearchAnswer = {
  /** When nothing fits: the filter that keeps most buyers away, and how many come without it. When that is the price: what they pay at most, or at least. */
  advice: { drop: keyof SearchQuery; from?: number; more: number; upTo?: number } | null;
  /** Buyers who fit, whatever piece of the map is shown. */
  all: number;
  /** Full cards for approved sellers and admins, previews for everybody else. The first `fits` of them fit, the last `others` only want the place, and those between are close. */
  cards: BuyerCardFacts[] | null;
  /** Buyers who miss by one thing, and not by much. */
  close: number;
  /** Null for the buyers of one pin. */
  curve: DemandCurve | null;
  /** What those who fit are like, taken together: the budget in the middle, who is new this week, who can buy within three months (not told to people who only see previews). */
  crowd: { budget: number; fresh: number; soon: number | null } | null;
  fits: number;
  /** What the address asked for and does not exist: somebody else's home, an unknown place. */
  gone: ("area" | "home")[];
  /** The places the chosen home lies in, by slug. */
  homeIn: string[];
  /** How many of those who fit were invited to the chosen home already. They come last. */
  invited: number;
  /** Nobody fits the home or the filters: so many of the cards are of people who want the place and miss more than a little. */
  others: number;
  page: number;
  /** Null when only another page, order, area or piece of the map was asked for: the pins stay the same then. */
  pins: Pin[] | null;
  previews: PreviewFacts[] | null;
  /** The seller has seen as many different buyers today as one can. */
  spent: boolean;
  /** Buyers who fit and want a place on the shown piece of the map. */
  total: number;
  /** Whose answer it is, null for a guest: a page made for somebody else has to start anew. */
  viewer: string | null;
};

/** How many buyers its list has, on all pages. */
export const listed = ({ close, others, total }: Pick<SearchAnswer, "close" | "others" | "total">) => total + close + others;

/** An answer, or in plain words why there is none. */
export type SearchResult = { answer: SearchAnswer; ok: true } | { message: string; ok: false };
