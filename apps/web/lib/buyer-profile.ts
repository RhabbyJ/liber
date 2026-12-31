import { asksAbout, bioProblem, LOWEST_PRICE, moneyProblems, orderPrices, placesProblem, tidyProfile, type Financing, type HomeType, type SearchQuery, type Timeline } from "@liber/validators";
import { areaContext, wishName, type Area } from "./areas";
import type { BuyerFacts } from "./buyer-facts";
import { number } from "./format";
import type { Wishes } from "./match";

/** A place on the buyer's list. */
export type ChosenArea = {
  /** LiberDoor no longer covers it, so it has to be replaced. */
  closed: boolean;
  /** The small line under the name. */
  context: string;
  /** As sellers read it. */
  name: string;
  slug: string;
  /** The larger places it lies in, by slug. */
  within: string[];
};

/** A place from LiberDoor's list as one of the buyer's own. */
export function chosenArea<T extends Area | undefined>(area: T) {
  return (area && { closed: false, context: areaContext(area), name: wishName({ city: area.city, label: area.name }), slug: area.slug, within: area.within ?? [] }) as T extends Area ? ChosenArea : ChosenArea | undefined;
}

/** Everything a buyer answers, the way the forms hold it. Null and an empty list mean "not said". */
export type BuyerAnswers = Omit<Wishes, "areas"> & {
  areas: ChosenArea[];
  bio: string;
  downPayment: number | null;
  financing: Financing | null;
  timeline: Timeline | null;
};

export const NO_ANSWERS: BuyerAnswers = {
  areas: [], bathroomsMin: null, bedroomsMin: null, bio: "", budgetMax: null, budgetMin: null, conditions: [], downPayment: null, financing: null, homeTypes: [],
  lotSizeMax: null, lotSizeMin: null, mustHaves: [], niceToHaves: [], squareFeetMax: null, squareFeetMin: null, timeline: null, yearBuiltMin: null,
};

/** What somebody looked for as a guest, as the first answers of their profile. What the map says about a home is a wish here. */
export function answersFrom({ baths, beds, price, type }: Pick<SearchQuery, "baths" | "beds" | "price" | "type">, area: ChosenArea | undefined): Partial<BuyerAnswers> {
  const said = <T,>(value: T | "any" | null) => (value === "any" ? null : value);
  const [bathroomsMin, bedroomsMin, budgetMax, homeType] = [said(baths), said(beds), said(price), said(type)];
  return {
    ...(area && { areas: [area] }), ...(bathroomsMin && { bathroomsMin }), ...(bedroomsMin !== null && { bedroomsMin }), ...(homeType && { homeTypes: [homeType] }),
    ...(budgetMax && budgetMax >= LOWEST_PRICE && { budgetMax }),
  };
}

/** The highest price with the zero that seems to be missing, or null. Only land and manufactured homes cost so little here. */
export const missesZero = ({ budgetMax, homeTypes }: Pick<BuyerAnswers, "budgetMax" | "homeTypes">) =>
  (budgetMax && budgetMax >= LOWEST_PRICE && budgetMax < 200_000 && !homeTypes.some((type) => ["LAND", "MANUFACTURED"].includes(type)) ? budgetMax * 10 : null);

/** The parts that are saved on their own, with the answers in each. In the order they are asked. */
export const PART_FIELDS = {
  areas: ["areas"],
  home: ["bathroomsMin", "bedroomsMin", "conditions", "homeTypes", "lotSizeMax", "lotSizeMin", "squareFeetMax", "squareFeetMin", "yearBuiltMin"],
  money: ["budgetMax", "budgetMin", "downPayment", "financing", "timeline"],
  features: ["mustHaves", "niceToHaves"],
  about: ["bio"],
} as const satisfies Record<string, readonly (keyof BuyerAnswers)[]>;
export type ProfilePart = keyof typeof PART_FIELDS;
export const PARTS = Object.keys(PART_FIELDS) as ProfilePart[];

function asSent(answer: BuyerAnswers[keyof BuyerAnswers]): string | string[] {
  if (Array.isArray(answer)) return answer.map((one) => (typeof one === "string" ? one : one.slug));
  return answer === null ? "" : String(answer);
}

/** The answers of one part as text. Two of them are equal when nothing in the part was changed. */
export const textOfPart = (part: ProfilePart, answers: BuyerAnswers) => JSON.stringify(Object.fromEntries(PART_FIELDS[part].map((field) => [field, asSent(answers[field])])));

/**
 * One part as the form its action reads. `before`: the part as this page had it from the server, as text. What is still
 * the same was not changed here, and another window's answer stays.
 */
export function formOfPart(part: ProfilePart, answers: BuyerAnswers, before?: string) {
  const form = new FormData();
  for (const field of PART_FIELDS[part]) for (const one of [asSent(answers[field])].flat()) form.append(field, one);
  if (before !== undefined) form.append("before", before);
  return form;
}

// The steps of the first time -------------------------------------------------------------------------------------

/** One question on each screen. After these a profile can be published. */
export const NEEDED = ["areas", "home", "money"] as const;
/** They make it better, and can wait. */
const EXTRAS = ["details", "features", "about"] as const;
export const STEPS = [...NEEDED, ...EXTRAS];
export type Step = (typeof STEPS)[number];
export const isNeeded = (step: Step) => (NEEDED as readonly Step[]).includes(step);
/** Two of them belong to the same part: what kind of home, and the details about it. */
export const partOfStep = (step: Step): ProfilePart => (step === "details" ? "home" : step);

/** Land has no features to wish for. */
export const stepsFor = ({ homeTypes }: Pick<BuyerAnswers, "homeTypes">) => STEPS.filter((step) => step !== "features" || asksAbout(homeTypes).features);

/** Where somebody goes on who comes back later: at what is missing, and otherwise behind the last thing they answered. */
export function openStep(answers: BuyerAnswers): Step {
  const missing = unfinishedStep(answers);
  if (missing) return missing;
  const extras = stepsFor(answers).filter((step) => !isNeeded(step));
  const last = extras.map((step) => isAnswered(step, answers)).lastIndexOf(true);
  return last < 0 ? "money" : extras[Math.min(last + 1, extras.length - 1)]!;
}

/** The way into a profile that is not online yet, called the same on every page. There is one as soon as an answer is saved. */
export const beginProfile = (profile: object | null) => (profile ? "Finish your profile" : "Create your profile");

/** Whether a step that may be left out has an answer. */
export function isAnswered(step: Step, answers: BuyerAnswers) {
  const { bio, conditions, lotSizeMax, lotSizeMin, mustHaves, niceToHaves, squareFeetMax, squareFeetMin, yearBuiltMin } = tidyProfile(answers);
  if (step === "about") return bio.trim() !== "";
  if (step === "features") return mustHaves.length + niceToHaves.length > 0;
  return step !== "details" || Boolean(conditions.length || lotSizeMax || lotSizeMin || squareFeetMax || squareFeetMin || yearBuiltMin);
}

/**
 * The prices once their two boxes are left; `typed` are the ones somebody just typed in. Two new ones in the wrong order
 * change places. Where a new one contradicts one from before, that one goes: "up to 500,000" must never end at the old 900,000.
 */
export function settlePrices(prices: Pick<BuyerAnswers, "budgetMax" | "budgetMin">, typed: ReadonlySet<"budgetMax" | "budgetMin">) {
  const ordered = orderPrices(prices);
  if (typed.size !== 1 || ordered.budgetMax === prices.budgetMax) return ordered;
  return typed.has("budgetMax") ? { ...prices, budgetMin: null } : { ...prices, budgetMax: null };
}

type Problems = Partial<Record<keyof BuyerAnswers, string>>;

/** What a draft may not hold either, by field. */
export function mistakesIn(part: ProfilePart, answers: BuyerAnswers): Problems {
  if (part === "money") return moneyProblems(orderPrices(answers));
  const wrong = part === "areas" && answers.areas.length ? placesProblem(answers.areas) : part === "about" ? bioProblem(answers.bio) : "";
  return wrong ? { [part === "about" ? "bio" : "areas"]: wrong } : {};
}

/** What keeps a part from being published: its mistakes, and the answers no profile can do without. */
export function problemsIn(part: ProfilePart, answers: BuyerAnswers): Problems {
  const missing: Problems = part === "areas" && !answers.areas.length ? { areas: placesProblem([]) }
    : part === "home" && !answers.homeTypes.length ? { homeTypes: "Choose at least one home type." }
      : part === "money" && !answers.budgetMax ? { budgetMax: "Enter your highest price." } : {};
  return { ...missing, ...mistakesIn(part, answers) };
}

/** Everything that keeps these answers from being published, by field. */
export const allProblems = (answers: BuyerAnswers): Problems => Object.assign({}, ...PARTS.map((part) => problemsIn(part, answers)));

/** Which answers are not there at all, by what the server says about each. A place that LiberDoor has closed is there, and wrong. */
export function lackedIn(problems: Record<string, string> | undefined = {}) {
  const lacked: Record<string, string> = allProblems(NO_ANSWERS);
  return Object.keys(problems).filter((field) => problems[field] === lacked[field]);
}

/** The first step that keeps a profile from being published, or null. */
export const unfinishedStep = (answers: BuyerAnswers) => stepsFor(answers).find((step) => Object.keys(problemsIn(partOfStep(step), answers)).length > 0) ?? null;

/** Whether a published profile would lose answers with these home types: rooms and features when it is only land. */
export function losesAnswers(answers: BuyerAnswers, homeTypes: HomeType[]) {
  const next = { ...answers, homeTypes };
  return PARTS.some((part) => textOfPart(part, tidyProfile(next)) !== textOfPart(part, next));
}

// What sellers see ------------------------------------------------------------------------------------------------

/** The profile as it would look once these answers are published. */
export function asSellersSee(answers: BuyerAnswers, me: Pick<BuyerFacts, "activeAt" | "badges" | "id" | "person">): BuyerFacts {
  const { areas, bio, downPayment, financing, timeline, ...wishes } = tidyProfile(answers);
  return {
    activeAt: me.activeAt, badges: me.badges, bio: bio.trim() || null, downPayment, financing, id: me.id, person: me.person, timeline,
    wishes: { ...wishes, areas: areas.map(({ name, slug }) => ({ id: slug, name, slug })) },
  };
}

// The choices -----------------------------------------------------------------------------------------------------

export const BEDS = [1, 2, 3, 4, 5] as const;
export const BATHS = [1, 1.5, 2, 2.5, 3, 4] as const;
export const SIZES = [500, 750, 1_000, 1_250, 1_500, 1_750, 2_000, 2_250, 2_500, 2_750, 3_000, 3_500, 4_000, 5_000, 7_500] as const;
const ACRE = 43_560;
export const LOTS = [1_000, 2_000, 3_000, 4_000, 5_000, 7_500, ACRE / 4, ACRE / 2, ACRE, 2 * ACRE, 5 * ACRE, 10 * ACRE, 20 * ACRE, 50 * ACRE, 100 * ACRE] as const;
export const YEARS = [2020, 2010, 2000, 1990, 1980, 1970, 1960, 1950, 1940, 1920, 1900] as const;

/** The usual amounts, and in its place the one already chosen when it is another one. */
export function withOwn(amounts: readonly number[], own: number | null) {
  if (own === null || amounts.includes(own)) return [...amounts];
  const falling = amounts[0]! > amounts.at(-1)!;
  return [...amounts, own].sort((one, other) => (falling ? other - one : one - other));
}

/** "5,000 sqft", "1/4 acre", "2 acres" */
export function lotName(squareFeet: number) {
  if (squareFeet === ACRE / 4) return "1/4 acre";
  if (squareFeet === ACRE / 2) return "1/2 acre";
  return squareFeet % ACRE ? `${number(squareFeet)} sqft` : `${number(squareFeet / ACRE)} ${squareFeet === ACRE ? "acre" : "acres"}`;
}
