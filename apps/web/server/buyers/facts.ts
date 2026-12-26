import type { Prisma } from "@liber/db";
import { HOME_TYPES } from "@liber/validators";
import { wishName } from "../../lib/areas";
import { isCovered } from "../../lib/badge-review";
import type { BuyerFacts } from "../../lib/buyer-facts";
import { dayKey } from "../../lib/format";
import type { Wishes } from "../../lib/match";
import { knownFeatures, numberOf } from "../homes/facts";
import { personSelect, publicPerson } from "../people";
import { testingMode } from "../testing-mode";

/** What buyerWishes() reads. The first area is the main one. */
export const wishesSelect = {
  bathroomsMin: true, bedroomsMin: true, budgetMax: true, budgetMin: true, conditions: true, homeTypes: true, lotSizeMax: true, lotSizeMin: true,
  mustHaves: true, niceToHaves: true, squareFeetMax: true, squareFeetMin: true, yearBuiltMin: true,
  desiredServiceAreas: { orderBy: { position: "asc" }, select: { serviceArea: { select: { city: true, id: true, label: true, liesIn: true, slug: true } } } },
} as const satisfies Prisma.BuyerProfileSelect;

/** What buyerFacts() reads. */
export const buyerSelect = {
  ...wishesSelect,
  badges: { orderBy: { badgeType: "asc" }, select: { badgeType: true, coversBudget: true, expiresAt: true, isTest: true }, where: { status: "ACTIVE" } },
  bio: true, downPayment: true, financing: true, id: true, lastRefreshedAt: true, timeline: true,
  user: { select: { ...personSelect, lastActiveAt: true } },
} as const satisfies Prisma.BuyerProfileSelect;
type BuyerRow = Prisma.BuyerProfileGetPayload<{ select: typeof buyerSelect }>;

export function buyerFacts(profile: BuyerRow): BuyerFacts {
  return {
    activeAt: `${dayKey(new Date(Math.max(profile.lastRefreshedAt.getTime(), profile.user.lastActiveAt?.getTime() ?? 0)))}T12:00:00Z`,
    badges: activeBadges(profile.badges, numberOf(profile.budgetMax)),
    bio: profile.bio?.trim() || null,
    downPayment: numberOf(profile.downPayment),
    financing: profile.financing,
    id: profile.id,
    person: publicPerson(profile.user),
    timeline: profile.timeline,
    wishes: buyerWishes(profile),
  };
}

export function buyerWishes(profile: Prisma.BuyerProfileGetPayload<{ select: typeof wishesSelect }>): Wishes {
  return {
    areas: profile.desiredServiceAreas.map(({ serviceArea: { city, id, label, liesIn, slug } }) => ({ id, name: wishName({ city: city ?? liesIn, label }), slug })),
    bathroomsMin: numberOf(profile.bathroomsMin),
    bedroomsMin: profile.bedroomsMin,
    budgetMax: numberOf(profile.budgetMax),
    budgetMin: numberOf(profile.budgetMin),
    conditions: [...profile.conditions],
    homeTypes: HOME_TYPES.map(({ value }) => value).filter((value) => profile.homeTypes.includes(value)),
    lotSizeMax: profile.lotSizeMax,
    lotSizeMin: profile.lotSizeMin,
    mustHaves: knownFeatures(profile.mustHaves),
    niceToHaves: knownFeatures(profile.niceToHaves),
    squareFeetMax: profile.squareFeetMax,
    squareFeetMin: profile.squareFeetMin,
    yearBuiltMin: profile.yearBuiltMin,
  };
}

/** A badge counts until the minute it expires, whether or not the clean-up has run; one from testing mode only while that is on. */
export const isRunning = ({ expiresAt, isTest }: { expiresAt: Date | null; isTest: boolean }, now = new Date()) => (!expiresAt || expiresAt > now) && (!isTest || testingMode());

/**
 * The badges others see. One about money only speaks for prices up to the one its paper is enough for: `price` is the
 * buyer's highest one, or that of a letter. Nobody else ever reads the amount, or that a badge is missing.
 */
export function activeBadges(badges: BuyerRow["badges"], price: number | null, now = new Date()) {
  return badges
    .filter((badge) => isRunning(badge, now) && isCovered(numberOf(badge.coversBudget), price))
    .map(({ badgeType, expiresAt, isTest }) => ({ expiresAt: expiresAt?.toISOString() ?? null, isTest, type: badgeType }));
}
