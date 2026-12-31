import { prisma, type Prisma } from "@liber/db";
import { areaContext, COUNTY, wishName, type Area } from "../../lib/areas";
import type { BuyerFacts } from "../../lib/buyer-facts";
import { allProblems, asSellersSee, chosenArea, NO_ANSWERS, type BuyerAnswers, type ChosenArea } from "../../lib/buyer-profile";
import { areaCatalogue } from "../areas/catalogue";
import type { SessionUser } from "../authz";
import { buyerFacts, buyerSelect, buyerWishes } from "../buyers/facts";
import { publicPerson } from "../people";
import { viewsOf } from "../search/marks";

/** A place as the buyer's own pages and saves read it: whether LiberDoor still covers it matters here. */
export const placeSelect = { active: true, city: true, id: true, label: true, liesIn: true, market: { select: { active: true } }, slug: true, type: true } as const;
type Place = Prisma.ServiceAreaGetPayload<{ select: typeof placeSelect }>;

export function placeOf({ active, label, liesIn, market, slug, type, ...place }: Place): ChosenArea {
  const city = place.city ?? liesIn;
  return { closed: !active || !market.active, context: areaContext({ city, name: label, type: type as Area["type"] }), name: wishName({ city, label }), slug, within: [] };
}

export const ownProfileSelect = {
  ...buyerSelect,
  desiredServiceAreas: { orderBy: { position: "asc" }, select: { serviceArea: { select: placeSelect } } },
  hiddenAt: true, hiddenReason: true, pausedAt: true, publishedAt: true, status: true, updatedAt: true,
} as const satisfies Prisma.BuyerProfileSelect;
export type OwnProfileRow = Prisma.BuyerProfileGetPayload<{ select: typeof ownProfileSelect }>;

/** The stored profile as the forms hold it. */
export function answersOf(row: OwnProfileRow): BuyerAnswers {
  const { downPayment, financing, timeline } = buyerFacts(row);
  return { ...buyerWishes(row), areas: row.desiredServiceAreas.map(({ serviceArea }) => placeOf(serviceArea)), bio: row.bio ?? "", downPayment, financing, timeline };
}

export type OwnProfile = {
  answers: BuyerAnswers;
  /** The same as sellers see it. */
  facts: BuyerFacts;
  /** While LiberDoor's team keeps it out of sight. `changed`: the buyer has changed it since, and the team looks again. */
  hidden: { changed: boolean; reason: string | null } | null;
  /** What keeps it from being published, by field. Empty once it can be. */
  problems: Partial<Record<keyof BuyerAnswers, string>>;
  /** Null as long as it was never online. A draft that has a date was, and has lost all its places since. */
  publishedAt: string | null;
  /** Null until something was saved. */
  status: OwnProfileRow["status"] | null;
};

/** The person's own profile, or empty answers for somebody who has not begun. */
export async function ownProfile(user: SessionUser): Promise<OwnProfile> {
  const [row, { bySlug }] = await Promise.all([
    prisma.buyerProfile.findUnique({ select: ownProfileSelect, where: { userId: user.id } }),
    areaCatalogue(),
  ]);
  if (!row) {
    const now = new Date().toISOString();
    const facts = asSellersSee(NO_ANSWERS, { activeAt: now, badges: [], id: "new", person: publicPerson(user) });
    return { answers: NO_ANSWERS, facts, hidden: null, problems: allProblems(NO_ANSWERS), publishedAt: null, status: null };
  }
  const answers = answersOf(row);
  // The list of all places knows what is around each of them.
  answers.areas = answers.areas.map((area) => (area.closed ? area : chosenArea(bySlug.get(area.slug)) ?? area));
  return {
    answers, facts: buyerFacts(row), hidden: row.hiddenAt && { changed: row.lastRefreshedAt > row.hiddenAt, reason: row.hiddenReason }, problems: allProblems(answers),
    publishedAt: row.publishedAt?.toISOString() ?? null, status: row.status,
  };
}

/** Large and well-known places all over the county, for people who would rather tap than type, and all of them at once. */
const WELL_KNOWN = ["san-fernando-valley", "westside-la", "south-bay", "san-gabriel-valley", "santa-monica", "pasadena", "long-beach", "burbank", "glendale", COUNTY];

export async function wellKnownPlaces(): Promise<ChosenArea[]> {
  const { bySlug } = await areaCatalogue();
  return WELL_KNOWN.flatMap((slug) => chosenArea(bySlug.get(slug)) ?? []);
}

/** What is happening around a profile. Numbers only: a buyer never learns which seller looked. */
export async function profileNews(buyerProfileId: string) {
  const [views, [waiting]] = await Promise.all([
    viewsOf(buyerProfileId),
    prisma.$queryRaw<{ invites: number }[]>`
      SELECT count(*)::integer AS invites FROM app_private.deals WHERE buyer_profile_id = ${buyerProfileId} AND phase = 'WAITING' AND hold IS NULL`,
  ]);
  return { invites: waiting!.invites, views };
}
