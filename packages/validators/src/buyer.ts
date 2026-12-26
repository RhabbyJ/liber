import { z } from "zod";
import { bioProblem, BIO_MAX, moneyProblems, orderPrices, orderSizes } from "./buyer-rules";
import { FINANCING, HOME_CONDITIONS, HOME_FEATURES, HOME_TYPES, LIMITS, MAX_AREAS, TIMELINES, valuesOf } from "./catalog";
import { optionalMoney, optionalNumber } from "./numbers";
import { choice, choices, optionalText } from "./text";

export * from "./buyer-rules";

// A buyer's profile in the five parts people fill in and change, each saved on its own. What was left blank becomes null:
// it has to replace what was there before.

/** "Any" is sent as nothing or as 0. */
const orNull = (value: number | undefined) => value || null;

/** The places in the order of the list, by the name in their address. The first one is the main one. */
export const buyerAreas = z.object({
  areas: z.preprocess(
    (value) => (value === undefined || value === "" ? [] : Array.isArray(value) ? value : [value]),
    z.array(z.string().max(80)).max(100).transform((slugs) => [...new Set(slugs)]).refine((slugs) => slugs.length <= MAX_AREAS, `Choose up to ${MAX_AREAS} places.`),
  ),
});

export const buyerHome = z.object({
  bathroomsMin: optionalNumber({ like: "2.5", max: LIMITS.baths, step: 0.5 }).transform(orNull),
  bedroomsMin: optionalNumber({ like: "3", max: LIMITS.beds }).transform(orNull),
  conditions: choices(valuesOf(HOME_CONDITIONS)),
  homeTypes: choices(valuesOf(HOME_TYPES)),
  lotSizeMax: optionalNumber({ like: "10,000", max: LIMITS.lot }).transform(orNull),
  lotSizeMin: optionalNumber({ like: "5,000", max: LIMITS.lot }).transform(orNull),
  squareFeetMax: optionalNumber({ like: "3,000", max: LIMITS.feet }).transform(orNull),
  squareFeetMin: optionalNumber({ like: "1,500", max: LIMITS.feet }).transform(orNull),
  yearBuiltMin: optionalNumber({ like: "1980", max: LIMITS.year.max, min: LIMITS.year.min }).transform(orNull),
}).transform(orderSizes);

export const buyerFeatures = z.object({
  mustHaves: choices(valuesOf(HOME_FEATURES)),
  niceToHaves: choices(valuesOf(HOME_FEATURES)),
}).transform(({ mustHaves, niceToHaves }) => ({ mustHaves, niceToHaves: niceToHaves.filter((feature) => !mustHaves.includes(feature)) }));

export const buyerMoney = z.object({
  budgetMax: optionalMoney({ like: "850,000", max: LIMITS.price }).transform(orNull),
  budgetMin: optionalMoney({ like: "700,000", max: LIMITS.price }).transform(orNull),
  downPayment: optionalMoney({ like: "170,000", max: LIMITS.price }).transform(orNull),
  financing: choice(valuesOf(FINANCING)).transform((value) => value ?? null),
  timeline: choice(valuesOf(TIMELINES)).transform((value) => value ?? null),
}).transform(orderPrices).superRefine((money, context) => {
  for (const [field, message] of Object.entries(moneyProblems(money))) context.addIssue({ code: "custom", message, path: [field] });
});

export const buyerAbout = z.object({
  bio: optionalText(BIO_MAX, { tooLong: `Keep it to ${BIO_MAX} characters.` }).superRefine((bio, context) => {
    const problem = bio ? bioProblem(bio) : "";
    if (problem) context.addIssue({ code: "custom", message: problem });
  }).transform((bio) => bio ?? null),
});

/** Everything a save can change, as it is stored; `areas` are still the names from the address. */
export type BuyerInput = z.output<typeof buyerAreas> & z.output<typeof buyerHome> & z.output<typeof buyerFeatures> & z.output<typeof buyerMoney> & z.output<typeof buyerAbout>;
