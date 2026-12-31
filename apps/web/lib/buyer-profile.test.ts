import { EMPTY_SEARCH, readSearch, BIO_MAX, bioProblem, buyerAbout, buyerAreas, buyerFeatures, buyerHome, buyerMoney, contactDetailIn, HOME_CONDITIONS, isAboutPeople, tidyProfile } from "@liber/validators";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { formObject } from "../server/core/input";
import {
  allProblems, answersFrom, asSellersSee, formOfPart, isAnswered, losesAnswers, lotName, missesZero, mistakesIn, NO_ANSWERS, openStep, PARTS, problemsIn, settlePrices, SIZES, stepsFor, textOfPart, unfinishedStep, withOwn, YEARS,
  type BuyerAnswers, type ChosenArea,
} from "./buyer-profile";

const place = (slug: string, closed = false): ChosenArea => ({ closed, context: "City", name: slug[0]!.toUpperCase() + slug.slice(1), slug, within: [] });
const answers = (some: Partial<BuyerAnswers>): BuyerAnswers => ({ ...NO_ANSWERS, ...some });
const complete = answers({ areas: [place("pasadena")], budgetMax: 1_200_000, homeTypes: ["HOME"] });
/** The first message of each field, or the checked values. */
function check<S extends z.ZodType>(schema: S, fields: Record<string, string | string[]>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) for (const one of [value].flat()) form.append(name, one);
  const result = schema.safeParse(formObject(form, schema));
  return result.success ? result.data : Object.fromEntries(result.error.issues.map(({ message, path }) => [path.join("."), message]));
}

it("begins with what somebody looked for as a guest, and with nothing that they did not say", () => {
  const { query } = readSearch("area=pasadena&price=900000&beds=3&baths=2&type=HOME");
  expect(answersFrom(query, place("pasadena"))).toEqual({ areas: [place("pasadena")], bathroomsMin: 2, bedroomsMin: 3, budgetMax: 900_000, homeTypes: ["HOME"] });
  expect(answersFrom(EMPTY_SEARCH, undefined)).toEqual({});
  expect(answersFrom({ baths: "any", beds: 0, price: 500, type: "any" }, undefined)).toEqual({ bedroomsMin: 0 });
});

it("sees a zero that is missing in a budget, but not where homes can cost so little", () => {
  const meant = (budgetMax: number | null, ...homeTypes: BuyerAnswers["homeTypes"]) => missesZero({ budgetMax, homeTypes });
  expect([meant(95_000, "HOME"), meant(95_000), meant(199_999, "HOME", "CONDO")]).toEqual([950_000, 950_000, 1_999_990]);
  expect([meant(200_000, "HOME"), meant(9_000, "HOME"), meant(null, "HOME"), meant(95_000, "LAND"), meant(95_000, "HOME", "MANUFACTURED")]).toEqual([null, null, null, null, null]);
});

describe("what a buyer types", () => {
  it("takes numbers the way people write them", () => {
    expect(check(buyerHome, { bathroomsMin: "2.5", bedroomsMin: "3", homeTypes: "HOME", lotSizeMin: "52,000", squareFeetMin: "1850", yearBuiltMin: "1985" }))
      .toMatchObject({ bathroomsMin: 2.5, bedroomsMin: 3, lotSizeMin: 52_000, squareFeetMin: 1_850, yearBuiltMin: 1985 });
    expect(check(buyerMoney, { budgetMax: "$1.2M", budgetMin: "850k", downPayment: "240,000", financing: "CONVENTIONAL", timeline: "ASAP" }))
      .toEqual({ budgetMax: 1_200_000, budgetMin: 850_000, downPayment: 240_000, financing: "CONVENTIONAL", timeline: "ASAP" });
  });

  it("refuses what cannot be a number instead of guessing", () => {
    expect(check(buyerHome, { bathroomsMin: "2.25", bedroomsMin: "three", homeTypes: "HOME", squareFeetMin: "200,000", yearBuiltMin: "85" })).toEqual({
      bathroomsMin: "Use whole or half baths, like 2.5.", bedroomsMin: "Enter a whole number, like 3.", squareFeetMin: "Enter 100,000 or less.", yearBuiltMin: "Enter 1800 or more.",
    });
  });

  it("puts a lowest and a highest value into the right order", () => {
    expect(check(buyerMoney, { budgetMax: "800,000", budgetMin: "950,000" })).toMatchObject({ budgetMax: 950_000, budgetMin: 800_000 });
    expect(check(buyerHome, { homeTypes: "HOME", lotSizeMax: "4,000", lotSizeMin: "9,000", squareFeetMax: "1,000", squareFeetMin: "2,000" }))
      .toMatchObject({ lotSizeMax: 9_000, lotSizeMin: 4_000, squareFeetMax: 2_000, squareFeetMin: 1_000 });
  });

  it("lets a new price win over one from before, instead of making something else of the two", () => {
    const from = { budgetMax: 1_250_000, budgetMin: 900_000 };
    expect(settlePrices({ ...from, budgetMax: 500_000 }, new Set(["budgetMax"]))).toEqual({ budgetMax: 500_000, budgetMin: null });
    expect(settlePrices({ ...from, budgetMin: 1_500_000 }, new Set(["budgetMin"]))).toEqual({ budgetMax: null, budgetMin: 1_500_000 });
    expect(settlePrices({ budgetMax: 500_000, budgetMin: 900_000 }, new Set(["budgetMax", "budgetMin"]))).toEqual({ budgetMax: 900_000, budgetMin: 500_000 });
    // Fine together, or not a whole price yet: nothing changes.
    for (const prices of [from, { ...from, budgetMax: 950 }]) expect(settlePrices(prices, new Set(["budgetMax"]))).toEqual(prices);
  });

  it("asks when an amount cannot be meant, and never swaps it with one that can", () => {
    expect(check(buyerMoney, { budgetMax: "850" })).toEqual({ budgetMax: "Enter the full price, like 850,000." });
    expect(check(buyerMoney, { budgetMax: "850", budgetMin: "700,000" })).toEqual({ budgetMax: "Enter the full price, like 850,000." });
    expect(check(buyerMoney, { budgetMax: "850,000", budgetMin: "700" })).toEqual({ budgetMin: "Enter the full price, like 700,000." });
    expect(check(buyerMoney, { budgetMax: "850,000", downPayment: "170" })).toEqual({ downPayment: "Enter the full amount, like 170,000." });
    expect(check(buyerMoney, { budgetMax: "500,000", downPayment: "600,000", financing: "CONVENTIONAL" })).toEqual({ downPayment: "This is more than your highest price." });
    expect(check(buyerMoney, { budgetMax: "850", downPayment: "170,000" })).toEqual({ budgetMax: "Enter the full price, like 850,000." });
    expect(check(buyerMoney, { budgetMax: "100,000,001" })).toEqual({ budgetMax: "Enter $100,000,000 or less." });
  });

  it("reads nothing and zero as no limit, and stores that", () => {
    expect(check(buyerMoney, { budgetMax: "", budgetMin: "0", downPayment: "", financing: "", timeline: "" }))
      .toEqual({ budgetMax: null, budgetMin: null, downPayment: null, financing: null, timeline: null });
    expect(check(buyerAbout, { bio: "  \n " })).toEqual({ bio: null });
  });

  it("keeps every ticked box, only known ones, and a must-have only once", () => {
    expect(check(buyerFeatures, { mustHaves: ["YARD", "GARAGE"], niceToHaves: ["GARAGE", "POOL"] })).toEqual({ mustHaves: ["GARAGE", "YARD"], niceToHaves: ["POOL"] });
    expect(check(buyerFeatures, { mustHaves: "GOOD_SCHOOLS" })).toHaveProperty("mustHaves.0");
  });

  it("keeps the order of the places, each once and five at most", () => {
    expect(check(buyerAreas, { areas: ["venice", "pasadena", "venice"] })).toEqual({ areas: ["venice", "pasadena"] });
    expect(check(buyerAreas, {})).toEqual({ areas: [] });
    expect(check(buyerAreas, { areas: ["a", "b", "c", "d", "e", "f"] })).toEqual({ areas: "Choose up to 5 places." });
  });
});

describe("a profile sellers can find", () => {
  const wishes = answers({
    ...complete, bathroomsMin: 2, bedroomsMin: 3, conditions: ["FIXER"], downPayment: 200_000, lotSizeMin: 5_000, mustHaves: ["GARAGE"], niceToHaves: ["POOL"], squareFeetMin: 1_500, yearBuiltMin: 1980,
  });

  it("has no answers that say nothing about the chosen homes", () => {
    expect(tidyProfile(wishes)).toEqual(wishes);
    expect(tidyProfile({ ...wishes, homeTypes: ["LAND", "HOME"] })).toMatchObject({ bedroomsMin: 3, lotSizeMin: 5_000 });
    expect(tidyProfile({ ...wishes, homeTypes: ["CONDO"] })).toEqual({ ...wishes, homeTypes: ["CONDO"], lotSizeMin: null });
    expect(tidyProfile({ ...wishes, homeTypes: ["LAND"] })).toEqual({ ...complete, downPayment: 200_000, homeTypes: ["LAND"], lotSizeMin: 5_000 });
    expect(tidyProfile({ ...wishes, financing: "CASH" })).toMatchObject({ downPayment: null, financing: "CASH" });
    expect(tidyProfile({ ...wishes, conditions: HOME_CONDITIONS.map(({ value }) => value) })).toMatchObject({ conditions: [] });
  });

  it("warns before land takes them away, and only when there are some", () => {
    expect(losesAnswers(wishes, ["LAND"])).toBe(true);
    expect(losesAnswers(wishes, ["TOWNHOUSE", "LAND"])).toBe(false);
    expect(losesAnswers({ ...complete, lotSizeMin: 5_000 }, ["LAND"])).toBe(false);
  });
});

describe("the text for sellers", () => {
  it.each([
    ["an email address", "Write to maya.r+home@example.co.uk please"],
    ["an email address", "maya (at) example (dot) com"],
    ["an email address", "I'm maya at gmail dot com"],
    ["an email address", "maya at example dot org"],
    ["a phone number", "Call (310) 555-0142 after six"],
    ["a phone number", "310.555.0142"],
    ["a phone number", "+1 3105550142"],
    ["a phone number", "Call me at 310 555 0142, I want to move this spring."],
    ["a phone number", "Evenings,310-555-0142."],
    ["a phone number", "+49 170 555 01 42 9"],
    ["a link", "See https://example.org/maya"],
    ["a link", "www.example.org"],
    ["a link", "my page is mayahomes.com"],
    ["a link", "bit.ly/3xYz"],
    ["a link", "see maya.homes"],
    ["an account name", "I'm @maya_looks on there"],
  ])("finds %s in %j", (found, text) => {
    expect(contactDetailIn(text)).toBe(found);
    expect(bioProblem(text)).toContain(found);
  });

  it.each([
    "Ready to move this spring. A garage matters more than a big garden.",
    "Up to $1,250,000 for 1,800-2,400 sqft on a 5000 sqft lot, built 1950-1990.",
    "91104, 91105 or 91106. Or 91104 91105 91106 without commas.",
    "2-3 beds, 2.5 baths, 1/4 acre and/or a patio, move-in by 6/30/2027.",
    "We sell first (escrow closes 03/15/2027), so 60 to 90 days is fine.",
    "Quiet street,near a park.We can wait.",
    "A big yard.House or condo, close to us both.",
    "Pre-approved for 1200000 with 20% down, closing within 30 days",
    "At least 1,500 sq.ft/3 beds.",
    "I like a yard.And/or a balcony.",
    "Something quiet, nearby.Online I saw a few.",
  ])("has nothing against %j", (text) => expect(contactDetailIn(text)).toBeNull());

  it.each([
    "We are a young Christian family with 3 kids and want a safe neighborhood.",
    "My wife and I work downtown.",
    "Close to our church, please.",
    "I'm 67, retired, and want a single story.",
    "We’re expecting a baby.",
  ])("reminds of what sellers may not choose by in %j", (text) => expect(isAboutPeople(text)).toBe(true));

  it.each([
    "A single-family house with a family room and a big kitchen.",
    "Room for a baby grand, and church-style windows would be a dream.",
    "I'm 10 minutes from work now and would like to stay close.",
    "A garage matters more to me than a big yard, and I can be flexible about the closing date.",
  ])("says nothing about %j", (text) => expect(isAboutPeople(text)).toBe(false));

  it("counts characters the way people do", () => {
    expect(check(buyerAbout, { bio: "🏡".repeat(BIO_MAX) })).toEqual({ bio: "🏡".repeat(BIO_MAX) });
    expect(check(buyerAbout, { bio: "a".repeat(BIO_MAX + 1) })).toEqual({ bio: `Keep it to ${BIO_MAX} characters.` });
  });
});

describe("what goes to the server", () => {
  const SCHEMAS = { about: buyerAbout, areas: buyerAreas, features: buyerFeatures, home: buyerHome, money: buyerMoney };
  const chosen = answers({
    areas: [place("venice"), place("pasadena")], bathroomsMin: 2.5, bedroomsMin: 3, bio: "A garage matters.", budgetMax: 1_200_000, budgetMin: 900_000, conditions: ["FIXER"],
    downPayment: 240_000, financing: "CONVENTIONAL", homeTypes: ["HOME", "CONDO"], lotSizeMin: 5_000, mustHaves: ["GARAGE"], niceToHaves: ["POOL", "VIEW"], squareFeetMax: 3_000,
    squareFeetMin: 1_500, timeline: "THREE_MONTHS", yearBuiltMin: 1980,
  });

  it.each([["every answer", chosen, ["venice", "pasadena"]], ["no answer", NO_ANSWERS, []]] as const)("is the same as what was chosen, with %s", (_, given, areas) => {
    const sent = Object.assign({}, ...PARTS.map((part) => SCHEMAS[part].parse(formObject(formOfPart(part, given), SCHEMAS[part]))));
    expect(sent).toEqual({ ...given, areas, bio: given.bio || null });
  });

  it("reads the same from what the page had before", () => {
    for (const given of [chosen, NO_ANSWERS]) for (const part of PARTS) {
      const form = formOfPart(part, chosen, textOfPart(part, given));
      expect(SCHEMAS[part].parse(JSON.parse(String(form.get("before"))))).toEqual(SCHEMAS[part].parse(formObject(formOfPart(part, given), SCHEMAS[part])));
      form.delete("before");
      expect([...form]).toEqual([...formOfPart(part, chosen)]);
    }
  });
});

describe("the steps", () => {
  it("ask first for what a profile needs", () => {
    expect(stepsFor(NO_ANSWERS)).toEqual(["areas", "home", "money", "details", "features", "about"]);
    expect(stepsFor({ homeTypes: ["LAND"] })).toEqual(["areas", "home", "money", "details", "about"]);
    expect(stepsFor({ homeTypes: ["LAND", "HOME"] })).toContain("features");
  });

  it("go on at what is missing, and else behind the last answer", () => {
    const areas = [place("pasadena")];
    expect(openStep(NO_ANSWERS)).toBe("areas");
    expect(openStep(answers({ areas }))).toBe("home");
    expect(openStep(answers({ areas, homeTypes: ["HOME"], niceToHaves: ["POOL"] }))).toBe("money");
    expect(openStep(complete)).toBe("money");
    expect(openStep({ ...complete, squareFeetMin: 1_500 })).toBe("features");
    expect(openStep({ ...complete, niceToHaves: ["POOL"] })).toBe("about");
    expect(openStep({ ...complete, bio: "Hello." })).toBe("about");
    expect(openStep({ ...complete, homeTypes: ["LAND"], lotSizeMin: 5_000, niceToHaves: ["POOL"] })).toBe("about");
    expect(openStep({ ...complete, areas: [place("pasadena", true)] })).toBe("areas");
  });

  it("name the first one that still needs something", () => {
    expect(unfinishedStep(complete)).toBeNull();
    expect(unfinishedStep({ ...complete, budgetMax: null, homeTypes: [] })).toBe("home");
    expect(unfinishedStep({ ...complete, bio: "me@example.com" })).toBe("about");
    expect(Object.keys(allProblems({ ...complete, bio: "me@example.com", budgetMax: null }))).toEqual(["budgetMax", "bio"]);
    expect(allProblems(complete)).toEqual({});
    expect(unfinishedStep({ ...complete, areas: [place("pasadena"), place("altadena", true)] })).toBe("areas");
  });

  it("tell a gap, which a draft may have, from a mistake, which nothing may have", () => {
    expect(problemsIn("money", NO_ANSWERS)).toEqual({ budgetMax: "Enter your highest price." });
    expect(mistakesIn("money", NO_ANSWERS)).toEqual({});
    expect(mistakesIn("money", answers({ budgetMax: 850 }))).toEqual({ budgetMax: "Enter the full price, like 850,000." });
    expect(problemsIn("areas", NO_ANSWERS)).toEqual({ areas: "Choose at least one place." });
    expect(mistakesIn("areas", NO_ANSWERS)).toEqual({});
    expect(mistakesIn("areas", answers({ areas: [place("altadena", true)] }))).toEqual({ areas: "LiberDoor no longer covers Altadena. Choose another place." });
    expect(mistakesIn("areas", answers({ areas: [place("pasadena"), place("altadena", true)] })).areas).toContain("Remove it or choose another place.");
    expect(problemsIn("features", NO_ANSWERS)).toEqual({});
  });

  it("know whether an optional step was answered", () => {
    expect(isAnswered("details", NO_ANSWERS)).toBe(false);
    expect(isAnswered("details", answers({ yearBuiltMin: 1980 }))).toBe(true);
    expect(isAnswered("details", answers({ homeTypes: ["LAND"], yearBuiltMin: 1980 }))).toBe(false);
    expect(isAnswered("features", answers({ niceToHaves: ["VIEW"] }))).toBe(true);
  });
});

it("shows the preview the way it will be saved", () => {
  const me = { activeAt: "2026-12-24T00:00:00.000Z", badges: [], id: "me", person: { code: "B-1", color: 0, name: "Maya R." } };
  const seen = asSellersSee(answers({ ...complete, bio: " Hello ", budgetMax: 800_000, budgetMin: 900_000, downPayment: 100_000, financing: "CASH", homeTypes: ["LAND"], bedroomsMin: 3, mustHaves: ["GARAGE"] }), me);
  expect(seen).toMatchObject({ bio: "Hello", downPayment: null, wishes: { areas: [{ name: "Pasadena" }], bedroomsMin: null, budgetMax: 900_000, budgetMin: 800_000, mustHaves: [] } });
});

it("offers the usual amounts and keeps an unusual one", () => {
  expect(withOwn(SIZES, 1_850)).toEqual([...SIZES.slice(0, 6), 1_850, ...SIZES.slice(6)]);
  expect(withOwn(SIZES, 1_500)).toEqual(SIZES);
  expect(withOwn(YEARS, 1985).slice(3, 6)).toEqual([1990, 1985, 1980]);
  expect([5_000, 6_250, 10_890, 21_780, 43_560, 217_800].map(lotName)).toEqual(["5,000 sqft", "6,250 sqft", "1/4 acre", "1/2 acre", "1 acre", "5 acres"]);
});
