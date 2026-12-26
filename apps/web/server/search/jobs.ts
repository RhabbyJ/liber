import { prisma, Prisma } from "@liber/db";
import { readSearch, type Alert } from "@liber/validators";
import { inTransaction } from "../core/db";
import type { Job } from "../jobs/job";
import { notify } from "../notify/notify";
import { readDemand, type DemandInput } from "./demand-query";
import { demandAsker } from "./saved-searches";

/** Minutes between two looks for whoever wants to know at once. */
const INSTANT = 15;
/** The hour in Los Angeles from which on a daily alert is on its way. */
const MORNING = 8;
const BATCH = 25;
/** More new buyers than this for one search in one go are not counted one by one. */
const MOST_NEW = 1_000;
/** Somebody may have been saved a moment before the last look and only then become visible. Nobody is told of twice, so looking back costs nothing. */
const LOOK_BACK_MS = 60_000;

type Due = { alert: Alert; checkedAt: Date; id: string; name: string; query: string; userId: string; viewedAt: Date };

/** Tells sellers about buyers they have not seen in a saved search yet. */
async function tellSellers({ deadline, now }: { deadline: number; now: Date }) {
  let alerts = 0;
  const failed: string[] = [];
  let problem: unknown;
  const isLate = () => Date.now() >= deadline;
  while (!isLate()) {
    const due = await dueSearches(now, failed);
    if (!due.length) break;
    for (const search of due) {
      if (isLate()) break;
      try {
        if (await tellAbout(search, now)) alerts += 1;
      } catch (error) {
        // One search that cannot be read must not keep the others from being told.
        failed.push(search.id);
        problem ??= error;
      }
    }
  }
  if (problem) throw problem;
  return { alerts };
}

/** The longest waiting ones, of both kinds in turn: at eight in the morning everybody's daily alert is due, and nobody who wants to know at once waits for all of them. */
const dueSearches = (now: Date, failed: string[]) => prisma.$queryRaw<Due[]>`
  SELECT search.id::text, search.alert, search."checkedAt", search.name, search.query, search."userId"::text, search."viewedAt"
  FROM public."SavedSearch" search JOIN public."User" person ON person.id = search."userId" AND person.status = 'ACTIVE'
  WHERE CASE search.alert
      WHEN 'INSTANT' THEN search."checkedAt" <= ${new Date(now.getTime() - (INSTANT - 1) * 60_000)}
      WHEN 'DAILY' THEN search."checkedAt" < ${morningBefore(now)}
      ELSE false END
    AND ('ADMIN' = ANY (person.roles) OR EXISTS (SELECT 1 FROM app_private.active_sellers seller WHERE seller.user_id = person.id))
    AND search.id <> ALL (${failed}::uuid[])
  ORDER BY row_number() OVER (PARTITION BY search.alert ORDER BY search."checkedAt", search.id), search.alert DESC LIMIT ${BATCH}`;

/** The last time it was eight in the morning, in winter as in summer. */
const morningBefore = (now: Date) => Prisma.sql`
  ((date_trunc('day', ${now}::timestamptz AT TIME ZONE 'America/Los_Angeles' - make_interval(hours => ${MORNING}::integer)) + make_interval(hours => ${MORNING}::integer)) AT TIME ZONE 'America/Los_Angeles')`;

/** True when there was something to tell. */
async function tellAbout({ alert, checkedAt, id, name, query, userId, viewedAt }: Due, now: Date) {
  const asked = readSearch(query).query;
  const { input } = (await demandAsker(userId, [asked]))(asked);
  const look = async (after: Required<Pick<DemandInput, "perPage" | "since" | "unseen">>) => (input ? readDemand({ ...input, ...after, now, only: "new", page: 1 }) : { ids: [], total: 0 });
  const found = await look({ perPage: MOST_NEW, since: new Date(checkedAt.getTime() - LOOK_BACK_MS), unseen: { search: id } });
  // The line takes the place of the one nobody has read yet, so it counts as the page of saved searches does: everybody who is new since the seller was there.
  const { total: fresh } = found.total ? await look({ perPage: 1, since: viewedAt, unseen: { by: viewedAt, search: id } }) : found;
  return inTransaction(async (tx) => {
    // Another runner was faster, or the seller opened or changed the search meanwhile: this answer belongs to nobody any more.
    const { count: mine } = await tx.savedSearch.updateMany({ data: { checkedAt: now }, where: { alert, checkedAt, id, viewedAt } });
    if (!mine) return false;
    // The buyers who fit come first, the close matches behind them are nothing to write about.
    const count = await tx.$executeRaw`
      INSERT INTO public."SavedSearchHit" ("savedSearchId", "buyerProfileId", "foundAt")
      SELECT ${id}::uuid, buyer.id, clock_timestamp() FROM public."BuyerProfile" buyer WHERE buyer.id = ANY (${found.ids.slice(0, found.total)}::text[])
      ON CONFLICT DO NOTHING`;
    const tells = count > 0 && fresh > 0;
    if (tells) await notify(tx, "SEARCH_ALERT", userId, { at: now.toISOString(), count: fresh, name, query: [query, "sort=changed"].filter(Boolean).join("&"), searchId: id });
    return tells;
  });
}

/** Which buyers a seller saw is only needed for the limit of one day. */
const forgetShown = () => prisma.$executeRaw`DELETE FROM public."BuyersShown" WHERE day < current_date - 30`;

/** Alerts for saved searches. */
export const jobs: Job[] = [
  { every: INSTANT, name: "Tell sellers about new buyers", run: tellSellers, seconds: 40 },
  { every: 24 * 60, name: "Forget who was shown to whom", run: async () => ({ forgotten: await forgetShown() }) },
];
