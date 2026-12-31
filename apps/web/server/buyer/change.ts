import { MAX_AREAS, tidyProfile, tidyText, type BuyerInput } from "@liber/validators";
import { isCovered } from "../../lib/badge-review";
import { allProblems, mistakesIn, PART_FIELDS, problemsIn, type ProfilePart } from "../../lib/buyer-profile";
import { inTransaction, type Tx } from "../core/db";
import { AppError, conflict, invalid } from "../core/errors";
import { summarizeError } from "../error-summary";
import { isRunning } from "../buyers/facts";
import { numberOf } from "../homes/facts";
import { giveIdentityBadge, requireIdentity } from "../identity/check";
import { combine } from "./combine";
import { answersOf, ownProfileSelect, placeOf, placeSelect, type OwnProfileRow } from "./profile";

/** Answers a seller can search by. A corrected word or another down payment changes no search. */
const SEARCHED = new Set<string>([...PART_FIELDS.areas, ...PART_FIELDS.home, ...PART_FIELDS.features, "budgetMax", "budgetMin", "financing", "timeline"]);
const WEEK = 7 * 86_400_000;

/** The page shows something that is no longer so, and only loading it again helps. */
const outOfDate = (message: string) => new AppError("OUT_OF_DATE", message, { status: 409 });

/** Runs a change on the person's own profile while nobody else can change it. The first change makes the profile. */
async function changeProfile<T>(userId: string, change: (tx: Tx, row: OwnProfileRow) => Promise<T>): Promise<T> {
  try {
    return await inTransaction(async (tx) => {
      await tx.buyerProfile.createMany({ data: { userId }, skipDuplicates: true });
      await tx.$queryRaw`SELECT id FROM public."BuyerProfile" WHERE "userId" = ${userId}::uuid FOR NO KEY UPDATE`;
      return change(tx, await tx.buyerProfile.findUniqueOrThrow({ select: ownProfileSelect, where: { userId } }));
    });
  } catch (error) {
    // Everything is checked in words before. What is left is a place that was closed in the same moment.
    if (summarizeError(error).dbCode === "23514") throw outOfDate("One of your places was just closed. Load this page again and choose another one.");
    throw error;
  }
}

/**
 * Saves what a page changed in one part, see `combine`: `before` is that part as the page had it from the server. A draft
 * may still have gaps, and keeps the answers that say nothing about the chosen homes. A profile that was online once does
 * neither. Answers whether it was, and which badge its new highest price is too high for.
 */
export function saveProfile(userId: string, part: ProfilePart, now: Partial<BuyerInput>, before: Partial<BuyerInput> | null = null) {
  return changeProfile(userId, async (tx, row) => {
    const wasOnline = row.publishedAt !== null;
    const had = answersOf(row);
    const stored: BuyerInput = { ...had, areas: had.areas.map(({ slug }) => slug), bio: had.bio || null };
    const combined = combine(stored, now, before);
    // Numbers can be put together, words cannot: one of two texts would be gone.
    const words = tidyText(stored.bio);
    if (before && "bio" in before && combined.bio !== words && words !== before.bio) {
      throw outOfDate("You changed these words in another window too. Copy what you wrote here, then load this page again.");
    }
    const next = wasOnline ? tidyProfile(combined) : combined;
    const places = now.areas ? await placesFor(tx, next.areas) : null;
    const problems = (wasOnline ? problemsIn : mistakesIn)(part, { ...next, areas: places?.map(placeOf) ?? had.areas, bio: next.bio ?? "" });
    const [first] = Object.values(problems);
    if (first || next.areas.length > MAX_AREAS) {
      // The page would be told about something that it does not show.
      const isMixed = fieldsOf(now).some((field) => key(combined[field]) !== key(now[field]));
      throw isMixed ? outOfDate("You changed this in another window too, and the two don't go together. Load this page again.") : invalid(first!, problems);
    }

    const changed = fieldsOf(next).filter((field) => key(next[field]) !== key(stored[field]));
    const moved = next.areas.join() !== stored.areas.join();
    if (moved) {
      await tx.buyerDesiredServiceArea.deleteMany({ where: { buyerProfileId: row.id } });
      await tx.buyerDesiredServiceArea.createMany({ data: places!.map(({ id }, position) => ({ buyerProfileId: row.id, position, serviceAreaId: id })) });
    }
    const at = new Date();
    await tx.buyerProfile.update({
      data: {
        ...columnsOf(next, changed.filter((field) => field !== "areas")),
        ...(changed.some((field) => SEARCHED.has(field)) ? { criteriaChangedAt: at } : {}),
        // While it is hidden, this date tells the reviewers that the buyer changed something.
        ...(!row.hiddenAt || moved || changed.length ? { lastRefreshedAt: at } : {}),
      },
      select: { id: true },
      where: { id: row.id },
    });
    const badges = changed.includes("budgetMax") ? await tx.buyerBadge.findMany({ orderBy: { badgeType: "asc" }, where: { buyerProfileId: row.id, coversBudget: { not: null }, status: "ACTIVE" } }) : [];
    const lost = badges.map(({ coversBudget, ...badge }) => ({ ...badge, covers: numberOf(coversBudget)! }))
      .find((badge) => isRunning(badge) && isCovered(badge.covers, stored.budgetMax) && !isCovered(badge.covers, next.budgetMax));
    return { lost: lost && { badge: lost.badgeType, covers: lost.covers }, wasOnline };
  });
}

/** Puts a draft or a paused profile online. `first`: it never was before. */
export function publishProfile(userId: string) {
  return changeProfile(userId, async (tx, row) => {
    const answer = { first: row.publishedAt === null, hidden: row.hiddenAt !== null };
    if (row.status === "ACTIVE") return { ...answer, first: false };
    const answers = answersOf(row);
    const problems = allProblems(answers);
    // One open place kept it online, and is enough to come back. The page names the closed ones.
    if (row.status === "PAUSED" && answers.areas.some(({ closed }) => !closed)) delete problems.areas;
    const messages = Object.values(problems);
    if (messages.length) throw invalid(messages.length === 1 ? messages[0]! : "A few answers are still missing.", problems);
    if (answer.first) await requireIdentity(tx, userId, "One last step: verify your ID, and sellers can find you.");
    const now = new Date();
    // Off and on again is nothing new, or the switch would be a way to the top of the newest buyers. A week away is.
    // Profiles that were paused before LiberDoor remembered since when go by their last change.
    const isNew = row.status === "DRAFT" || now.getTime() - (row.pausedAt ?? row.updatedAt).getTime() > WEEK;
    const tidy = tidyProfile(answers);
    await tx.buyerProfile.update({
      data: {
        ...(answer.first ? columnsOf(tidy, [...PART_FIELDS.home, ...PART_FIELDS.features, ...PART_FIELDS.money]) : {}),
        // Searches find it again, so alerts have to look at it. They report nobody twice.
        criteriaChangedAt: now, pausedAt: null, status: "ACTIVE", ...(isNew ? { publishedAt: now } : {}), ...(row.hiddenAt ? {} : { lastRefreshedAt: now }),
      },
      select: { id: true }, where: { id: row.id },
    });
    await giveIdentityBadge(tx, userId); // for whoever was verified before they had a profile
    return answer;
  });
}

/** Takes it out of search and of new invites. What was begun goes on: no invite and no chat ends. */
export function pauseProfile(userId: string) {
  return changeProfile(userId, async (tx, row) => {
    if (row.status === "DRAFT") throw conflict("This profile isn't published, so sellers can't find it.");
    if (row.status === "ACTIVE") await tx.buyerProfile.update({ data: { pausedAt: new Date(), status: "PAUSED" }, select: { id: true }, where: { id: row.id } });
  });
}

/** The places behind the names, in the same order. */
async function placesFor(tx: Tx, slugs: string[]) {
  const known = await tx.serviceArea.findMany({ orderBy: { active: "desc" }, select: placeSelect, where: { slug: { in: slugs }, type: { in: ["city", "neighborhood", "region", "zip"] } } });
  const places = slugs.flatMap((slug) => known.find((place) => place.slug === slug) ?? []);
  const wrong = "Choose your places from the list.";
  if (places.length < slugs.length) throw invalid(wrong, { areas: wrong });
  return places;
}

const fieldsOf = (answers: Partial<BuyerInput>) => Object.keys(answers) as (keyof BuyerInput)[];
type Columns = Omit<BuyerInput, "areas">;
const columnsOf = (answers: Columns, fields: readonly (keyof Columns)[]) => Object.fromEntries(fields.map((field) => [field, answers[field]])) as Partial<Columns>;
/** Lists are compared by what is in them, not by their order. */
const key = (value: unknown) => JSON.stringify(Array.isArray(value) ? [...value].sort() : value);
