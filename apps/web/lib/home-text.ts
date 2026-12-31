import { describes, FINANCING, HOME_CONDITIONS, HOME_FEATURES, HOME_TYPES, labelOf, TIMELINES } from "@liber/validators";
import type { IconName } from "../components/icon";
import type { BuyerFacts } from "./buyer-facts";
import { lotName } from "./buyer-profile";
import { countOf, date, listOf, money, moneyRange, number, phraseOf } from "./format";
import type { HomeFacts } from "./home-facts";
import type { Wishes } from "./match";

/** One fact as a page lists it. */
export type Fact = { icon: IconName; key: string; label: string; value: string };

const sqft = (size: number) => `${number(size)} sqft`;

type Counts = Pick<HomeFacts, "baths" | "beds" | "lotSize" | "squareFeet" | "type">;

/** "3 bds", "2 ba", "1,600 sqft": the parts of the line under a price. Land shows its lot. */
export function homeCounts({ baths, beds, lotSize, squareFeet, type }: Counts): string[] {
  if (type === "LAND") return lotSize ? [lotText(lotSize)] : [];
  return [
    beds === null ? "" : beds === 0 ? "Studio" : `${beds} ${beds === 1 ? "bd" : "bds"}`,
    baths === null ? "" : `${number(baths)} ba`,
    squareFeet ? `${number(squareFeet)} sqft` : "",
  ].filter(Boolean);
}

/** "6,098 sqft", or acres from half an acre on. */
export function lotSizeText(squareFeet: number) {
  if (squareFeet < 21_780) return sqft(squareFeet);
  const acres = Math.round(squareFeet / 4_356) / 10;
  return `${number(acres)} ${acres === 1 ? "acre" : "acres"}`;
}
/** "6,098 sqft lot", "1.2 acre lot" */
export const lotText = (squareFeet: number) => `${lotSizeText(squareFeet).replace("acres", "acre")} lot`;

/** For a home that was opened for invites while the team tests. */
export const TEST_HOME = "Test home: ownership not checked";

export const priceText = (home: Pick<HomeFacts, "price">) => (home.price ? money(home.price) : "No price yet");

/** "Down $50,000 since your invite", or null when it costs what it did then. */
export function priceMove({ price, priceAtInvite }: Pick<HomeFacts, "price" | "priceAtInvite">) {
  if (!price || !priceAtInvite || price === priceAtInvite) return null;
  const down = price < priceAtInvite;
  return { down, text: `${down ? "Down" : "Up"} ${money(Math.abs(price - priceAtInvite))} since your invite` };
}

/** "Pasadena, CA 91104" */
export function placeText({ city, state, zip }: Pick<HomeFacts, "city" | "state" | "zip">) {
  return [city, [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

/** Everything known about a home beyond price and address, in the order people ask for it. */
export function homeFactList(home: HomeFacts): Fact[] {
  const facts: (Fact | false)[] = [
    { icon: "home", key: "type", label: "Home type", value: labelOf(HOME_TYPES, home.type) },
    home.beds !== null && { icon: "bed", key: "beds", label: "Bedrooms", value: home.beds === 0 ? "Studio" : String(home.beds) },
    home.baths !== null && { icon: "bath", key: "baths", label: "Bathrooms", value: number(home.baths) },
    home.squareFeet !== null && { icon: "ruler", key: "size", label: "Size", value: sqft(home.squareFeet) },
    home.lotSize !== null && { icon: "land", key: "lot", label: "Lot", value: lotSizeText(home.lotSize) },
    home.yearBuilt !== null && { icon: "calendar", key: "year", label: "Year built", value: String(home.yearBuilt) },
    home.stories !== null && { icon: "expand", key: "stories", label: "Stories", value: String(home.stories) },
    home.parkingSpaces !== null && { icon: "car", key: "parking", label: "Parking", value: home.parkingSpaces ? countOf(home.parkingSpaces, "space") : "None" },
    home.condition !== null && { icon: "wrench", key: "condition", label: "Condition", value: labelOf(HOME_CONDITIONS, home.condition) },
    home.hoaMonthly !== null && { icon: "money", key: "hoa", label: "HOA", value: home.hoaMonthly ? `${money(home.hoaMonthly)} a month` : "None" },
    home.price !== null && home.squareFeet ? { icon: "tag", key: "perFoot", label: "Price per sqft", value: money(Math.round(home.price / home.squareFeet)) } : false,
  ];
  return facts.filter((fact): fact is Fact => Boolean(fact));
}

export const featureNames = (features: readonly string[]) => features.map((feature) => labelOf(HOME_FEATURES, feature)).filter(Boolean);

/** "$900K to $1.2M", or "Budget not set". */
export const budgetText = ({ budgetMax, budgetMin }: Pick<Wishes, "budgetMax" | "budgetMin">) => moneyRange(budgetMin, budgetMax) || "Budget not set";

/** "Pasadena", "Pasadena or 91107", "Pasadena, 91107 and 2 more". The place somebody asked about comes first. */
export function areasText(areas: { name: string; slug: string }[], first?: string | null) {
  const names = [...areas].sort((one, other) => Number(other.slug === first) - Number(one.slug === first)).map(({ name }) => name);
  if (names.length <= 3) return listOf(names, "or");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

/** "House or condo", "Any home type" */
export function homeTypesText(types: Wishes["homeTypes"]) {
  return types.length ? phraseOf(types.map((type) => labelOf(HOME_TYPES, type)), "or") : "Any home type";
}

/** "3+ bds", "2+ ba", "1,500+ sqft": the parts of the line under a buyer's budget. */
export function wishCounts({ bathroomsMin, bedroomsMin, squareFeetMin }: Pick<Wishes, "bathroomsMin" | "bedroomsMin" | "squareFeetMin">): string[] {
  return [
    bedroomsMin ? `${bedroomsMin}+ bds` : "",
    bathroomsMin ? `${number(bathroomsMin)}+ ba` : "",
    squareFeetMin ? `${number(squareFeetMin)}+ sqft` : "",
  ].filter(Boolean);
}

/** "1,500 sqft or more", "5,000 to 7,500 sqft", "5,000 sqft to 1/2 acre", "Up to 2 acres" */
function span(min: number | null, max: number | null, name: (size: number) => string) {
  if (!min || !max) return min ? `${name(min)} or more` : max ? `Up to ${name(max)}` : "";
  const [from, to] = [name(min), name(max)];
  const unit = to.slice(to.lastIndexOf(" "));
  return `${from.endsWith(unit) ? from.slice(0, -unit.length) : from} to ${to}`;
}

export const sizeWish = ({ squareFeetMax, squareFeetMin }: Pick<Wishes, "squareFeetMax" | "squareFeetMin">) => span(squareFeetMin, squareFeetMax, sqft);
export const lotWish = ({ lotSizeMax, lotSizeMin }: Pick<Wishes, "lotSizeMax" | "lotSizeMin">) => span(lotSizeMin, lotSizeMax, lotName);

/** Everything a buyer asked for. What they left open is not listed. */
export function wishList({ downPayment, financing, timeline, wishes }: Pick<BuyerFacts, "downPayment" | "financing" | "timeline" | "wishes">): Fact[] {
  const facts: Fact[] = [
    { icon: "money", key: "budget", label: "Budget", value: moneyRange(wishes.budgetMin, wishes.budgetMax, money) },
    { icon: "map-pin", key: "areas", label: wishes.areas.length > 1 ? "Areas" : "Area", value: listOf(wishes.areas.map(({ name }) => name), "or") },
    { icon: "home", key: "type", label: "Home type", value: homeTypesText(wishes.homeTypes) },
    { icon: "bed", key: "beds", label: "Bedrooms", value: wishes.bedroomsMin ? `${wishes.bedroomsMin} or more` : "" },
    { icon: "bath", key: "baths", label: "Bathrooms", value: wishes.bathroomsMin ? `${number(wishes.bathroomsMin)} or more` : "" },
    { icon: "ruler", key: "size", label: "Size", value: sizeWish(wishes) },
    { icon: "land", key: "lot", label: "Lot", value: lotWish(wishes) },
    { icon: "calendar", key: "year", label: "Year built", value: wishes.yearBuiltMin ? `${wishes.yearBuiltMin} or newer` : "" },
    { icon: "wrench", key: "condition", label: "Condition", value: phraseOf(wishes.conditions.map((value) => labelOf(HOME_CONDITIONS, value)), "or") },
    { icon: "check", key: "must", label: "Must have", value: phraseOf(featureNames(wishes.mustHaves)) },
    { icon: "star", key: "nice", label: "Nice to have", value: phraseOf(featureNames(wishes.niceToHaves)) },
    { icon: "doc", key: "financing", label: "Paying with", value: labelOf(FINANCING, financing) },
    { icon: "key", key: "down", label: "Down payment", value: downPayment ? money(downPayment) : "" },
    { icon: "clock", key: "timeline", label: "Buying", value: labelOf(TIMELINES, timeline) },
  ];
  return facts.filter(({ value }) => value);
}

export const badgeUntil = (expiresAt: string | null) => (expiresAt ? `Until ${date(expiresAt)}` : "");

/** What nearly every buyer asks about first. */
export function isDescribed({ baths, beds, lotSize, squareFeet, type }: Pick<HomeFacts, "baths" | "beds" | "lotSize" | "squareFeet" | "type">) {
  return describes(type).rooms ? beds !== null && baths !== null && squareFeet !== null : lotSize !== null;
}

/**
 * That somebody wants this home is the reason for all the rest, so it stands there from the first day. "Fits" is only said once
 * the home has a price and a size: before that everybody fits who looks around there.
 */
export function foundText(home: Pick<HomeFacts, "baths" | "beds" | "lotSize" | "price" | "squareFeet" | "type">, { close, exact }: { close: number; exact: number }) {
  if (exact && (home.price === null || !isDescribed(home))) return `${countOf(exact, "buyer")} ${exact === 1 ? "looks" : "look"} for a home here`;
  if (exact) return `${countOf(exact, "buyer")} ${exact === 1 ? "fits" : "fit"}`;
  return close ? `No buyer fits yet, ${close} ${close === 1 ? "comes" : "come"} close` : "No buyer fits yet";
}
