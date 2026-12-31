import { type Financing, HOME_CONDITIONS, type HomeCondition, type HomeFeature, type HomeType, LIMITS } from "./catalog";
import { LOWEST_PRICE } from "./property-rules";

// What a buyer's profile has to respect, checked while somebody fills it in and again on the server.
// Plain functions, so the browser needs no zod for them.

/** The longest text about the plans. */
export const BIO_MAX = 800;
/** Nobody puts less down. A smaller number is "170" meant as 170,000. */
const LOWEST_DOWN_PAYMENT = 1_000;

/** What makes sense to ask for these home types. While none is chosen, everything does. */
export function asksAbout(types: readonly HomeType[]) {
  const rooms = !types.length || types.some((type) => type !== "LAND");
  return { features: rooms, lot: !types.length || types.some((type) => type !== "CONDO"), rooms };
}

/** The lower one first, whichever box it was typed into. */
export function inOrder(min: number | null, max: number | null): [min: number | null, max: number | null] {
  return min !== null && max !== null && min > max ? [max, min] : [min, max];
}

type Sizes = { lotSizeMax: number | null; lotSizeMin: number | null; squareFeetMax: number | null; squareFeetMin: number | null };
type Home = Sizes & { bathroomsMin: number | null; bedroomsMin: number | null; conditions: HomeCondition[]; homeTypes: HomeType[]; yearBuiltMin: number | null };
type Prices = { budgetMax: number | null; budgetMin: number | null };
type Money = Prices & { downPayment: number | null; financing: Financing | null };
type Features = { mustHaves: HomeFeature[]; niceToHaves: HomeFeature[] };

export function orderSizes<T extends Sizes>(home: T): T {
  const [lotSizeMin, lotSizeMax] = inOrder(home.lotSizeMin, home.lotSizeMax);
  const [squareFeetMin, squareFeetMax] = inOrder(home.squareFeetMin, home.squareFeetMax);
  return { ...home, lotSizeMax, lotSizeMin, squareFeetMax, squareFeetMin };
}

/** "From 700,000 up to 850" is no wrong order but a price that is not finished: it stays, and is asked about. */
export function orderPrices<T extends Prices>(money: T): T {
  if ([money.budgetMin, money.budgetMax].some((price) => price !== null && price < LOWEST_PRICE)) return money;
  const [budgetMin, budgetMax] = inOrder(money.budgetMin, money.budgetMax);
  return { ...money, budgetMax, budgetMin };
}

/**
 * A profile without the answers that say nothing about what was chosen: land has no rooms and no features, a condo no lot
 * of its own, and cash pays the whole price. A draft keeps them, so that changing one's mind costs nothing.
 */
export function tidyProfile<T extends Features & Home & Money>(answers: T): T {
  const { features, lot, rooms } = asksAbout(answers.homeTypes);
  return {
    ...orderPrices(orderSizes(answers)),
    // Every condition is the same as any condition.
    ...(rooms && answers.conditions.length < HOME_CONDITIONS.length ? {} : { conditions: [] }),
    ...(rooms ? {} : { bathroomsMin: null, bedroomsMin: null, squareFeetMax: null, squareFeetMin: null, yearBuiltMin: null }),
    ...(lot ? {} : { lotSizeMax: null, lotSizeMin: null }),
    ...(features ? {} : { mustHaves: [], niceToHaves: [] }),
    ...(answers.financing === "CASH" ? { downPayment: null } : {}),
  };
}

export const priceProblem = (price: number | null, like = "850,000") => (price === null ? ""
  : price < LOWEST_PRICE ? `Enter the full price, like ${like}.`
    : price > LIMITS.price ? `Enter $${LIMITS.price.toLocaleString("en-US")} or less.` : "");

/** One message for every amount that cannot be meant. */
export function moneyProblems({ budgetMax, budgetMin, downPayment, financing }: Money) {
  const problems: Partial<Record<"budgetMax" | "budgetMin" | "downPayment", string>> = {};
  const [most, least] = [priceProblem(budgetMax, "850,000"), priceProblem(budgetMin, "700,000")];
  if (least) problems.budgetMin = least;
  if (most) problems.budgetMax = most;
  if (financing !== "CASH" && downPayment !== null) {
    if (downPayment < LOWEST_DOWN_PAYMENT) problems.downPayment = "Enter the full amount, like 170,000.";
    else if (!most && budgetMax !== null && downPayment > budgetMax) problems.downPayment = "This is more than your highest price.";
  }
  return problems;
}

/** Why this list of places cannot stay as it is, or an empty string. */
export function placesProblem(areas: readonly { closed?: boolean; name: string }[]) {
  if (!areas.length) return "Choose at least one place.";
  const closed = areas.filter((area) => area.closed).map(({ name }) => name);
  if (!closed.length) return "";
  return `LiberDoor no longer covers ${closed.join(" and ")}. ${areas.length === closed.length ? "Choose another place." : "Remove it or choose another place."}`;
}

const CONTACT = [
  // maya@example.com, maya (at) example (dot) com, maya at example dot com, my name at gmail.com
  ["an email address", /[\w.+-]+\s*(?:@|[([]\s*at\s*[)\]])\s*[\w-]+\s*(?:\.|[([]\s*dot\s*[)\]]|\sdot\s)\s*[a-z]{2,}|\bat\s+[\w-]+\s+dot\s+[a-z]{2,}\b|\b(?:gmail|yahoo|hotmail|outlook|icloud|aol)\s*(?:\.|\sdot\s)\s*com\b/i],
  ["a link", /\b(?:https?:\/\/|www\.)\S|\b[a-z0-9][a-z0-9-]*\.(?:com|net|org|biz|io|realty|xyz)\b/i],
  // These endings are words as well, and so is what stands before a slash. After a forgotten space they begin with a
  // capital: "A big yard.House or condo.", "I like a yard.And/or a balcony." And "1,500 sq.ft/3 beds" is a size.
  ["a link", /\b[A-Za-z0-9][A-Za-z0-9-]*\.(?:(?:app|co|homes|house|info|link|ly|me|online|page|site|us)\b|(?!(?:and|ft)\/)[a-z]{2,}\/\S)/],
  ["an account name", /(?<![\w@.])@[a-z][\w.]{2,}/i],
  // Ten digits with the usual separators. Prices, sizes, years and ZIP codes are never written like that.
  ["a phone number", /(?<!\$|\d[.,]?)(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s./-]*\d{3}[\s./-]*\d{4}(?!\d|,\d)|\+\d[\d\s().-]{8,}\d/],
] as const;

/** Whether a text for sellers holds a way around LiberDoor, in words, or null. */
export const contactDetailIn = (text: string) => CONTACT.find(([, pattern]) => pattern.test(text))?.[0] ?? null;

/** Why a text cannot stay as it is, or an empty string. */
export function bioProblem(text: string) {
  if ([...text.trim()].length > BIO_MAX) return `Keep it to ${BIO_MAX} characters.`;
  const found = contactDetailIn(text);
  return found ? `This looks like ${found}. Leave it out: sellers reach you on LiberDoor, and your contact details stay private.` : "";
}

// Words about people that are hardly ever about a home: "family room", "single-family", "a baby grand" and "church-style
// windows" are none of them. Short on purpose: it reminds, it judges nothing, and what it misses does no harm.
const PEOPLE = new RegExp(`(?<![\\w-])(?:${[
  String.raw`(?<!\b(?:single|multi)\s)famil(?:y|ies)(?!\s+(?:rooms?|homes?|houses?|residences?|units?|sized?|styles?|dens?|kitchens?|areas?|baths?|bathrooms?)\b)`,
  "wife|husband|spouse|fianc[eé]e?|newlyweds?|married|divorced|pregnant",
  String.raw`(?:young|older|gay|engaged)\s+couple|single\s+(?:mom|mother|dad|father|parent|woman|man)`,
  String.raw`kids?|child(?:ren)?|toddlers?|teenagers?|grand(?:kids|child(?:ren)?|parents?)|(?:a|our|new)\s+baby(?!\s+(?:grand|blue)\b)`,
  String.raw`(?:my|our)\s+(?:\w+\s+)?(?:sons?|daughters?|mothers?|fathers?|moms?|dads?|parents)`,
  "christians?|catholics?|evangelicals?|jewish|muslims?|hindus?|buddhists?|mormons?|synagogues?|mosques?",
  String.raw`(?<!\b(?:converted|former|old)\s)church(?:es)?(?!\s+(?:styles?|windows?|doors?|pews?|ceilings?|conversions?|st|street|ave|avenue|rd|road|ln|lane)\b)`,
  String.raw`immigrants?|nationality|ethnicity|hispanics?|latin[oax]s?|african[\s-]americans?|lesbians?|lgbtq?|transgender`,
  String.raw`retired|retirees?|elderly|disabled|disabilit(?:y|ies)|in\s+(?:my|our)\s+(?:\w+\s+)?(?:[2-8]0s|(?:twen|thir|for|fif|six|seven)ties)`,
  String.raw`(?:we\s+are|we're|i\s+am|i'm)\s+(?:both\s+)?\d{2}(?=\s+(?:and\s+\d|years\s+old)|[.,])`,
].join("|")})(?![\\w-])`, "i");

/** Whether a text for sellers says something about the buyer that no seller may choose by. */
export const isAboutPeople = (text: string) => PEOPLE.test(text.replaceAll("’", "'"));
