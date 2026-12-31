import { BADGES, labelOf } from "@liber/validators";
import type { BuyerBadge, BuyerCardFacts, BuyerFacts } from "../../lib/buyer-facts";
import { placesAround, type Area } from "../../lib/areas";
import { ago, countOf, date, daysSince, listOf, money, shortMoney } from "../../lib/format";
import { homeTypesText, lotWish, sizeWish, wishCounts } from "../../lib/home-text";
import type { Wishes } from "../../lib/match";
import { firstName } from "../../lib/person";
import { placeName as areaTitle } from "../../lib/search-words";
import { shareOf, shareText } from "../profile/down-payment";

// How a buyer's page talks about the buyer. Browser-safe.

/** "today", "yesterday", "4 days ago", "Dec 3": days as they are in Los Angeles. */
function dayText(at: string, now: Date) {
  const days = daysSince(at, now);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return days < 7 ? `${days} days ago` : ago(at, now);
}

/** "Active today", "Active 4 days ago" */
export const activeText = (at: string, now = new Date()) => `Active ${dayText(at, now)}`;

type Visits = Pick<BuyerCardFacts, "updatedAt" | "viewedAt">;

/** Whether this seller has not opened the buyer since they changed what they look for or came back. */
export const isNews = ({ updatedAt, viewedAt }: Visits) => Boolean(updatedAt && !(viewedAt && viewedAt >= updatedAt));

/** Among the wishes it says "Anywhere in Los Angeles County". */
export const placeName = (wish: string) => wish.replace(/^Anywhere in /, "");

type News = Pick<BuyerCardFacts, "was"> & { wishes: { budgetMax: number | null } };

/**
 * The line on the page of such a buyer, its beginning and the rest: "Since your last visit" "up to $900,000, was
 * $850,000 · Altadena is new", or "Updated" "today, after you last looked" when nobody knows what else it was before.
 */
export function newsText({ updatedAt, was, wishes }: News & { updatedAt: string }, now = new Date()): [string, string] {
  if (!was) return ["Updated", `${dayText(updatedAt, now)}, after you last looked`];
  const areas = was.areas.map(placeName);
  const places = areas.length > 4 ? [...areas.slice(0, 3), `${areas.length - 3} more places`] : areas;
  return ["Since your last visit:", [
    was.budgetMax ? `${wishes.budgetMax ? `up to ${money(wishes.budgetMax)}, ` : ""}was ${money(was.budgetMax)}` : "",
    areas.length ? `${listOf(places)} ${areas.length === 1 ? "is" : "are"} new` : "",
  ].filter(Boolean).join(" · ")];
}

/** What is new to this seller since their last visit, in a word or two. Cards say nothing about buyers who stayed the same. */
export function newsWord({ isNew, was, wishes, ...visits }: Visits & News & Pick<BuyerCardFacts, "isNew">): string | null {
  if (isNews(visits)) {
    const [budget, places] = [was?.budgetMax ? shortMoney(was.budgetMax) : null, was?.areas.map(placeName) ?? []];
    // The card itself says "Up to $850K" for $850,400 too.
    if (budget && budget !== shortMoney(wishes.budgetMax ?? 0)) return `Was up to ${budget}`;
    return places.length === 1 ? `${places[0]} is new` : places.length ? countOf(places.length, "new place") : "Updated";
  }
  return isNew && !visits.viewedAt ? "New" : null;
}

type Wanted = Omit<Wishes, "areas"> & { areas: { name: string; slug: string }[] };
/** The place a search asks for. */
export type AskedArea = Pick<Area, "city" | "name" | "slug" | "type" | "within">;

/**
 * "House in Pasadena, Burbank +1": what and where in one line, counted as beside a pin. The place somebody asked about comes
 * first, and the picture shows all. Who only named a larger one around it is there for that: "House in San Fernando Valley, including Glendale".
 */
export function wantText({ areas, homeTypes }: Pick<Wanted, "areas" | "homeTypes">, asked?: AskedArea | null) {
  const what = homeTypesText(homeTypes);
  if (!areas.length) return what;
  const names = areas.map(({ name }) => placeName(name));
  if (asked && placesAround(asked).includes(areas[0]!.slug)) return `${what} in ${names[0]}, including ${areaTitle(asked)}${names.length > 1 ? `\u00a0+${names.length - 1}` : ""}`;
  return `${what} in ${names.slice(0, 2).join(", ")}${names.length > 2 ? `\u00a0+${names.length - 2}` : ""}`;
}

/** The line under the budget. Every card has one: whoever left it open takes any size. */
export function sizeCounts(wishes: Wanted): string[] {
  const counts = wishCounts(wishes);
  if (counts.length) return counts;
  return [wishes.homeTypes.length === 1 && wishes.homeTypes[0] === "LAND" ? lotWish(wishes) || "Any lot size" : sizeWish(wishes) || "Any size"];
}

/** The id of the heading with a buyer's name and budget. */
export const titleOf = (id: string) => `buyer-${id}`;

/**
 * What a badge is called for sellers. The same paper means more when somebody pays everything in cash than when it covers
 * a down payment. Without `financing` nothing is said about that: guests do not learn how anybody pays.
 */
export const badgeName = ({ isTest, type }: Pick<BuyerBadge, "isTest" | "type">, financing?: BuyerFacts["financing"]) =>
  type === "VERIFIED_FUNDS" && !isTest && financing === "CASH" ? "Cash buyer, verified funds" : `${labelOf(BADGES, type)}${isTest ? " (test)" : ""}`;

const MEANS: Record<BuyerBadge["type"], string> = {
  PRE_APPROVED: "LiberDoor checked the lender's letter. The loan itself still has to be approved.",
  VERIFIED_FUNDS: "LiberDoor checked proof that the money was there. Nobody holds or reserves it.",
  VERIFIED_IDENTITY: "A photo ID was checked. It has the same name as this account.",
};

/** What LiberDoor has seen, and what that does not mean. It never promises that a loan or a sale will happen. */
export function checksOf({ badges, financing, person }: Pick<BuyerFacts, "badges" | "financing" | "person">): { key: string; text: string; title: string; verified: boolean }[] {
  const checks = badges.map(({ expiresAt, isTest, type }) => ({
    key: type,
    text: isTest ? "Added for testing. Nothing was checked." : MEANS[type],
    title: `${labelOf(BADGES, type)}${isTest ? " (test)" : ""}${expiresAt ? ` until ${date(expiresAt)}` : ""}`,
    verified: !isTest,
  }));
  // Who somebody is says nothing about how they pay.
  if (checks.some(({ key, verified }) => verified && key !== "VERIFIED_IDENTITY")) return checks;
  const name = firstName(person);
  const ask = financing === "CASH" ? "proof of funds" : financing === "CONVENTIONAL" ? "a pre-approval letter" : "a pre-approval letter or proof of funds";
  return [...checks, {
    key: "none",
    text: financing ? `This is what ${name} says. Ask for ${ask} when you talk.` : `${name} hasn't said how they will pay. Ask when you talk.`,
    title: "How they pay",
    verified: false,
  }];
}

/** "$250,000, 20% of the top of the budget", with the share as the buyer reads it in their own form. */
export function downPaymentText({ downPayment, wishes }: Pick<BuyerFacts, "downPayment" | "wishes">) {
  if (!downPayment) return "";
  const share = shareOf(downPayment, wishes.budgetMax) ?? 0;
  return share >= 1 && share < 100 ? `${money(downPayment)}, ${shareText(share)}% of the top of the budget` : money(downPayment);
}
