import { readSearch } from "@liber/validators";
import { areaCatalogue } from "../areas/catalogue";
import type { SessionUser } from "../authz";
import type { Tx } from "../core/db";
import { buyer, person, seller, sessionUser, undone } from "../test/database";
import { scope } from "../test/transaction";
import { searchDemand } from "./demand";

/** At this price a test meets only its own buyers, anywhere in the county. */
export const DEAR = 37_000_000;
/** And here at any price. Its ZIP code is 91108. */
export const QUIET = "san-marino";

export const search = (address: string) => readSearch(address).query;

/** What the site does after answering is done. */
export const afterwards = () => Promise.all(scope.getStore()!.later);

/** undone(), without anybody else in the local database who can pay DEAR or would live in QUIET, and nothing that others change meanwhile is seen. */
export const alone = (test: (tx: Tx) => Promise<void>) => undone(async (tx) => {
  await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`;
  await tx.$executeRaw`
    UPDATE public."BuyerProfile" profile SET status = 'PAUSED'
    WHERE profile.status = 'ACTIVE' AND (profile."budgetMax" >= ${DEAR} OR EXISTS (
      SELECT 1 FROM public.buyer_desired_service_areas wanted
      JOIN public.service_area_overlaps same ON same.area_id = wanted.service_area_id AND same.share >= 0.5
      JOIN public.service_areas place ON place.id = same.other_id AND place.slug = ${QUIET}
      WHERE wanted.buyer_profile_id = profile.id))`;
  await test(tx);
});

/** A buyer who wants these places and can pay anything. */
export async function wants(tx: Tx, name: string, places: string[], profile: Parameters<typeof buyer>[2] = {}) {
  const { bySlug } = await areaCatalogue();
  return buyer(tx, name, {
    budgetMax: 40_000_000, ...profile, desiredServiceAreas: { create: places.map((slug, position) => ({ position, serviceAreaId: bySlug.get(slug)!.id })) },
  });
}

export const approvedSeller = async (tx: Tx) => (await sessionUser(tx, await seller(tx)))!;
export const admin = async (tx: Tx) => (await sessionUser(tx, await person(tx, ["ADMIN"], "Alex Admin")))!;

/** Who a search finds, by first name: those who fit in their order, the close matches, and who else wants the place when nobody fits. */
export async function found(viewer: SessionUser | null, address: string) {
  const { cards, fits, others, previews } = await searchDemand(viewer, search(address));
  const names = (cards ?? previews!).map(({ person: { name } }) => name.split(" ")[0]!);
  return { close: names.slice(fits, names.length - others), fit: names.slice(0, fits), ...(others && { others: names.slice(-others) }) };
}
