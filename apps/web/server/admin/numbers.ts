import { prisma, Prisma } from "@liber/db";
import { PLANS } from "@liber/validators";
import { hasStripe, isLive } from "../payments/stripe";

/** How far back the weeks go. */
export const WEEKS = 8;

export type Measure = {
  /** Its heading in the table, where every number is what one week added: "Invites sent". */
  each: string;
  label: string;
  /** How many there are. */
  now: number;
  /** What each week added, oldest first. The last one is the seven days up to now. */
  weeks: number[];
};
export type Numbers = {
  groups: { measures: Measure[]; title: string }[];
  /** Dollars a month from the plans that go on, at today's prices. Null while there are none to buy. */
  monthly: number | null;
  /** When each week ended, oldest first. */
  weeks: string[];
};

/** In the order of the way people take: they come, become visible, are invited, answer, meet, write a letter, agree, buy. */
const DEALS = [
  { each: "Invites sent", key: "sent", label: "Invites sent" },
  { each: "Replies", key: "answered", label: "Replies" },
  { each: "Chats opened", key: "chats", label: "Open chats" },
  { each: "Tours agreed", key: "tours", label: "Tours agreed" },
  { each: "Letters sent", key: "letters", label: "Letters sent" },
  { each: "Terms agreed", key: "agreed", label: "Terms agreed" },
  { each: "Contracts", key: "contracts", label: "Under contract" },
  { each: "Sales closed", key: "sold", label: "Sold" },
] as const;
const PEOPLE = [
  { each: "New buyers", key: "buyers", label: "Buyers" },
  { each: "New sellers", key: "sellers", label: "Sellers" },
  { each: "Profiles published", key: "published", label: "Published profiles" },
  { each: "Homes verified", key: "homes", label: "Verified homes" },
] as const;
const MONEY = [
  { each: "Plus begun", key: "plus", label: "Plus plans" },
  { each: "Pro begun", key: "pro", label: "Pro plans" },
  { each: "ID checks paid", key: "checks", label: "ID checks paid" },
] as const;
type Key = (typeof DEALS | typeof MONEY | typeof PEOPLE)[number]["key"];

/**
 * Everything that counts: `at` is when it happened, and `there` whether it still is so. A row that no longer is so still
 * belongs to its week, as a chat that was opened and has ended. What was undone does not count at all: a cancelled tour, a
 * hidden profile, a payment that was given back. Nor does a home that only testing mode opened, or what a test card paid.
 */
const counted = () => Prisma.sql`
  SELECT CASE role WHEN 'BUYER' THEN 'buyers' ELSE 'sellers' END AS key, person."createdAt" AS at, true AS there
  FROM public."User" person CROSS JOIN LATERAL unnest(person.roles) role WHERE role IN ('BUYER', 'SELLER') AND person.status = 'ACTIVE'
  UNION ALL
  SELECT 'published', profile."publishedAt", true FROM app_private.listed_buyers listed JOIN public."BuyerProfile" profile ON profile.id = listed.profile_id
  UNION ALL
  SELECT 'homes', approved.at, true FROM app_private.ready_homes home JOIN app_private.active_sellers seller ON seller.user_id = home.owner_id
  JOIN public."SellerProperty" verified ON verified.id = home.property_id AND verified."ownershipVerificationStatus" = 'APPROVED'
  CROSS JOIN LATERAL (
    SELECT max("reviewedAt") AS at FROM public."PropertyVerificationDecision"
    WHERE "propertyId" = home.property_id AND "propertyIdentityVersion" = home.version AND decision = 'APPROVED'
  ) approved
  UNION ALL
  SELECT 'sent', "sentAt", true FROM public."Invite"
  UNION ALL
  SELECT 'answered', coalesce("acceptedAt", "endedAt"), true FROM public."Invite" WHERE "acceptedAt" IS NOT NULL OR "endReason" = 'DECLINED'
  UNION ALL
  SELECT 'chats', invite."acceptedAt", deal.phase = 'OPEN' AND deal.hold IS NULL
  FROM public."Invite" invite JOIN app_private.deals deal ON deal.invite_id = invite.id WHERE invite."acceptedAt" IS NOT NULL
  UNION ALL
  SELECT 'tours', timezone('utc', "decidedAt"), true FROM public."Tour" WHERE status IN ('CONFIRMED', 'DONE')
  UNION ALL
  SELECT 'letters', "submittedAt", true FROM public."LoiRevision" WHERE sequence = 1
  UNION ALL
  SELECT 'agreed', "closedAt", true FROM public."LoiNegotiation" WHERE status = 'TERMS_ALIGNED'
  UNION ALL
  SELECT 'contracts', "contractAt", "saleClosedAt" IS NULL AND "fellThroughAt" IS NULL FROM public."LoiNegotiation" WHERE "contractAt" IS NOT NULL
  UNION ALL
  SELECT 'sold', "saleClosedAt", true FROM public."LoiNegotiation" WHERE "saleClosedAt" IS NOT NULL
  UNION ALL
  SELECT lower(plan::text), "createdAt", status <> 'ENDED' FROM public."SellerSubscription" WHERE "isLive" = ${isLive()}
  UNION ALL
  SELECT 'checks', "paidAt", true FROM public."IdentityCheck" WHERE "isLive" = ${isLive()} AND "paidAt" IS NOT NULL AND "amountCents" > 0 AND status <> 'REFUNDED'`;

/**
 * How LiberDoor goes, counted from the tables at this moment: nothing is tracked for it. Weeks are seven days back from now,
 * so the present one is as long as the others.
 */
export async function numbers(): Promise<Numbers> {
  const [[{ at, monthly }], rows] = await Promise.all([
    prisma.$queryRaw<[{ at: Date; monthly: number }]>`
      SELECT now() AS at, coalesce(sum(CASE plan WHEN 'PLUS' THEN ${PLANS.PLUS.price}::integer ELSE ${PLANS.PRO.price}::integer END), 0)::integer AS monthly
      FROM public."SellerSubscription" WHERE "isLive" = ${isLive()} AND status = 'ACTIVE' AND renews`,
    // -1 is everything from before the weeks shown, or without a day that anybody wrote down.
    prisma.$queryRaw<{ added: number; key: Key; there: number; week: number }[]>`
      SELECT key, week, count(*)::integer AS added, count(*) FILTER (WHERE there)::integer AS there FROM (
        SELECT key, there, CASE WHEN at > timezone('utc', now()) - ${WEEKS * 7} * interval '1 day'
          THEN greatest(0, floor(extract(epoch FROM timezone('utc', now()) - at) / 604800))::integer ELSE -1 END AS week
        FROM (${counted()}) counted
      ) by_week GROUP BY 1, 2`,
  ]);
  const oldestFirst = Array.from({ length: WEEKS }, (_, index) => WEEKS - 1 - index);
  const measured = (measures: readonly { each: string; key: Key; label: string }[]) => measures.map(({ each, key, label }): Measure => {
    const mine = rows.filter((row) => row.key === key);
    return { each, label, now: mine.reduce((sum, { there }) => sum + there, 0), weeks: oldestFirst.map((week) => mine.find((row) => row.week === week)?.added ?? 0) };
  });
  return {
    groups: [
      { measures: measured(PEOPLE), title: "People and homes" }, { measures: measured(DEALS), title: "Deals" },
      ...hasStripe() ? [{ measures: measured(MONEY), title: "Money" }] : [],
    ],
    monthly: hasStripe() ? monthly : null,
    weeks: oldestFirst.map((week) => new Date(at.getTime() - week * 7 * 86_400_000).toISOString()),
  };
}
