import { prisma } from "@liber/db";
import { LIMITS } from "@liber/validators";
import type { BuyerCardFacts } from "../../lib/buyer-facts";
import type { Wishes } from "../../lib/match";
import { hasRole, isApprovedSeller, type SessionUser } from "../authz";
import { buyersOpenTo } from "../buyers/access";
import { mayOpen } from "../buyers/opened";
import { inTransaction } from "../core/db";
import { notFound } from "../core/errors";

/** What a seller did with a buyer. Only this seller ever sees it. */
export type Marks = {
  /** When any of them last changed: of two answers about the same buyer, the later one counts. */
  changedAt: string | null;
  hidden: boolean;
  note: string | null;
  saved: boolean;
  viewedAt: string | null;
};

/** Saved and hidden exclude each other: saving somebody shows them again, hiding takes them off the saved list. */
export type Mark = "HIDDEN" | "NONE" | "SAVED";
export type MarkChange = {
  /** When the page that was shown had been read. Whatever the buyer changed since then was not on it. */
  asOf?: string;
  mark?: Mark;
  /** Null takes the note away. */
  note?: string | null;
  /** The notes that whoever types has seen, "" for none. One that is none of them was written elsewhere, and stays. */
  over?: string[];
  /** When they were marked like that before: an undo puts somebody back in the same place of the list. */
  since?: string;
  /** The buyer's page was shown on a screen. */
  viewed?: boolean;
};
/** The marks as they are now. `before`: the mark that was taken away, and when it had been made. */
export type ChangedMarks = Marks & { before?: { at: string; mark: Mark } | null };

/** What the buyer wanted when this seller last looked. Without a budget nobody knows. */
type Seen = { seenAreas: string[]; seenBudgetMax: number | null };
type Row = Seen & { hiddenAt: Date | null; lastViewedAt: Date | null; note: string | null; savedAt: Date | null; updatedAt: Date };
const NOTHING: Marks = { changedAt: null, hidden: false, note: null, saved: false, viewedAt: null };
const marksIn = ({ hiddenAt, lastViewedAt, note, savedAt, updatedAt }: Row): Marks =>
  ({ changedAt: updatedAt.toISOString(), hidden: hiddenAt !== null, note, saved: savedAt !== null, viewedAt: lastViewedAt?.toISOString() ?? null });

/** What this seller did with these buyers: saved, hidden, opened, noted. Every id gets an entry. `seen` is for newsOf(). */
export async function marksOf(sellerId: string, buyerProfileIds: string[]): Promise<Map<string, Marks & { seen: Seen | null }>> {
  const rows = buyerProfileIds.length ? await prisma.sellerBuyerMark.findMany({
    select: { buyerProfileId: true, hiddenAt: true, lastViewedAt: true, note: true, savedAt: true, seenAreas: true, seenBudgetMax: true, updatedAt: true },
    where: { buyerProfileId: { in: buyerProfileIds }, sellerId },
  }) : [];
  const marks = new Map<string, Marks & { seen: Seen | null }>(buyerProfileIds.map((id) => [id, { ...NOTHING, seen: null }]));
  for (const { buyerProfileId, ...row } of rows) marks.set(buyerProfileId, { ...marksIn(row), seen: row });
  return marks;
}

/**
 * What is new to this seller since they last opened a buyer: since when, and what they saw then where it is another one
 * now. Of other wishes nobody knows what they were, and coming back from a pause moves the same date: then it says no
 * more than that something was updated.
 */
export function newsOf({ seen, viewedAt }: { seen: Seen | null; viewedAt: string | null }, changedAt: Date, { areas, budgetMax }: Pick<Wishes, "areas" | "budgetMax">): Required<Pick<BuyerCardFacts, "updatedAt" | "was">> {
  const at = changedAt.toISOString();
  const updatedAt = viewedAt && at > viewedAt ? at : null;
  if (!updatedAt || !seen?.seenBudgetMax) return { updatedAt, was: null };
  // What was seen is kept up to the highest price that can be entered today.
  const budget = budgetMax && Math.min(budgetMax, LIMITS.price);
  const was = { areas: areas.filter(({ id }) => !seen.seenAreas.includes(id)).map(({ name }) => name), budgetMax: budget === seen.seenBudgetMax ? null : seen.seenBudgetMax };
  return { updatedAt, was: was.areas.length || was.budgetMax ? was : null };
}

/** How many different sellers opened this buyer's page, for the buyer. Numbers only, never who. */
export async function viewsOf(buyerProfileId: string): Promise<{ total: number; week: number }> {
  const [views] = await prisma.$queryRaw<{ total: number; week: number }[]>`
    SELECT count(*)::integer AS total, (count(*) FILTER (WHERE "lastViewedAt" > now() - interval '7 days'))::integer AS week
    FROM public."SellerBuyerMark" WHERE "buyerProfileId" = ${buyerProfileId} AND "lastViewedAt" IS NOT NULL`;
  return views;
}

/**
 * Saves, hides, notes or counts a visit. New marks need a buyer this person may open, or one they already marked, so that
 * taking something back always works. Removing never fails, whatever became of the buyer. The answer has all marks, so
 * whoever pressed the heart also learns what another device wrote.
 */
export async function changeMarks(viewer: SessionUser, buyerProfileId: string, { asOf, mark, note, over, since, viewed }: MarkChange): Promise<ChangedMarks> {
  const key = { buyerProfileId, sellerId: viewer.id };
  // Buyers are told how many sellers looked at them, so nobody else's visit counts.
  const visits = viewed === true && isApprovedSeller(viewer);
  const adds = mark === "SAVED" || mark === "HIDDEN" || typeof note === "string";
  if (visits || adds) {
    const [open, known] = await Promise.all([
      buyersOpenTo(viewer, [buyerProfileId]),
      visits ? null : prisma.sellerBuyerMark.findUnique({ select: { sellerId: true }, where: { sellerId_buyerProfileId: key } }),
    ]);
    if (!open.has(buyerProfileId) && !known) throw notFound();
  }
  // Whoever has opened too many was shown no page.
  const views = visits && (hasRole(viewer, "ADMIN") || await mayOpen(viewer.id, buyerProfileId));
  if (!views && mark === undefined && note === undefined) {
    const row = await prisma.sellerBuyerMark.findUnique({ where: { sellerId_buyerProfileId: key } });
    return row ? marksIn(row) : NOTHING;
  }

  return inTransaction(async (tx) => {
    if (views || adds) await tx.sellerBuyerMark.createMany({ data: key, skipDuplicates: true });
    // Two presses at once wait for each other here, whichever device they come from, and end in one clear state.
    const [row] = await tx.$queryRaw<(Row & { areas: string[]; budgetMax: number | null; criteriaChangedAt: Date })[]>`
      SELECT mark."hiddenAt", mark."lastViewedAt", mark.note, mark."savedAt", mark."seenAreas", mark."seenBudgetMax", mark."updatedAt",
        buyer."criteriaChangedAt", least(buyer."budgetMax", ${LIMITS.price})::integer AS "budgetMax",
        ARRAY(SELECT service_area_id FROM public.buyer_desired_service_areas WHERE buyer_profile_id = buyer.id) AS areas
      FROM public."SellerBuyerMark" mark JOIN public."BuyerProfile" buyer ON buyer.id = mark."buyerProfileId"
      WHERE mark."sellerId" = ${viewer.id}::uuid AND mark."buyerProfileId" = ${buyerProfileId} FOR NO KEY UPDATE OF mark`;
    if (!row) return NOTHING;
    const now = new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1));
    const earlier = (at: string | undefined) => (at && Date.parse(at) < now.getTime() ? new Date(at) : now);
    // The buyer changed something since the page was read. What was on it nobody knows here.
    const outdated = asOf !== undefined && row.criteriaChangedAt.toISOString() > asOf;
    const seenAt = outdated ? earlier(asOf) : now;
    const visit = views && seenAt > (row.lastViewedAt ?? 0);
    const after: Row = {
      // Somebody marked twice keeps their first place in the list.
      hiddenAt: mark === undefined ? row.hiddenAt : mark === "HIDDEN" ? row.hiddenAt ?? earlier(since) : null,
      lastViewedAt: visit ? seenAt : row.lastViewedAt,
      note: note === undefined || (over && !over.includes(row.note ?? "")) ? row.note : note,
      savedAt: mark === undefined ? row.savedAt : mark === "SAVED" ? row.savedAt ?? earlier(since) : null,
      seenAreas: !visit ? row.seenAreas : outdated ? [] : row.areas,
      seenBudgetMax: !visit ? row.seenBudgetMax : outdated ? null : row.budgetMax,
      updatedAt: now,
    };
    await tx.sellerBuyerMark.update({ data: after, select: { sellerId: true }, where: { sellerId_buyerProfileId: key } });
    const [taken, was]: [Date | null, Mark] = row.savedAt ? [row.savedAt, "SAVED"] : [row.hiddenAt, "HIDDEN"];
    return { ...marksIn(after), ...(mark === undefined ? {} : { before: taken && was !== mark ? { at: taken.toISOString(), mark: was } : null }) };
  });
}
