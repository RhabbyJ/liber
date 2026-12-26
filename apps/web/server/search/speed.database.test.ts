import { prisma, Prisma } from "@liber/db";
import { EMPTY_SEARCH } from "@liber/validators";
import { describe, expect, it } from "vitest";
import { areaCatalogue } from "../areas/catalogue";
import { similarBuyers } from "../buyers/similar";
import type { Tx } from "../core/db";
import { home } from "../test/database";
import { scope } from "../test/transaction";
import { demandSql, noteSql, pieceOf, type DemandInput } from "./demand-query";
import { countMatches, fitsByPrice } from "./matches";
import { approvedSeller } from "./search.test-helper";

/**
 * Whether the search stays quick with 25,000 buyers. It takes half a minute, so it only runs when asked for:
 * SEARCH_SPEED=1 npm run test:database -- speed. The numbers beside the cases are the median milliseconds on the computer
 * it was written on; a case fails when it takes four times as long, which a small machine in the cloud keeps.
 */
describe.skipIf(process.env.SEARCH_SPEED !== "1")("with 25,000 buyers", () => {
  it("every kind of search answers quickly", async () => {
    const undo = new Error("Undone on purpose.");
    await prisma.$transaction((tx) => scope.run({ later: [], savepoints: 0, tx }, async () => {
      const viewer = await approvedSeller(tx);
      const homes: string[] = [];
      for (let index = 0; index < 50; index += 1) homes.push(await home(tx, viewer.id));
      await fill(tx);
      const { areas, bySlug } = await areaCatalogue();
      const place = (...slugs: string[]) => new Set(slugs.map((slug) => bySlug.get(slug)!.id));
      const nothing = { baths: null, beds: null, condition: null, features: [], lotSize: null, price: null, squareFeet: null, type: null, yearBuilt: null };
      const own = { baths: 2, beds: 3, condition: "MOVE_IN_READY", features: ["GARAGE", "YARD"], lotSize: 6_000, price: 1_150_000, squareFeet: 1_800, type: "HOME", yearBuilt: 1980 } as const;
      const facts = { ...own, features: [...own.features] };
      const base: DemandInput = {
        home: { facts: nothing, id: "search" }, now: new Date(), page: 1, query: EMPTY_SEARCH, sort: "active", viewer: { id: viewer.id, rounded: false }, withCurve: true, withPins: true,
      };
      const price = { facts: { ...nothing, price: 1_150_000 }, id: "search" };
      const piece = pieceOf([-118.3, 34, -118, 34.3], areas);
      const list = { withCurve: false, withPins: false };
      const saved = async (name: string) => (await tx.savedSearch.create({ data: { name, query: name, userId: viewer.id }, select: { id: true } })).id;
      const [everybody, popular] = [await saved("everybody"), await saved("popular")];
      const note = (input: Partial<DemandInput>, search: string) => () => tx.$executeRaw(noteSql({ ...base, ...list, ...input, since: new Date(), sort: "new" }, search));
      // Somebody with many places has the most neighbors.
      const [open] = await tx.$queryRaw<{ id: string }[]>`SELECT buyer_profile_id AS id FROM public.buyer_desired_service_areas GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1`;

      const cases: Record<string, [usual: number, input: DemandInput | (() => Promise<unknown>)]> = {
        "everybody": [160, base],
        "everybody, as a guest": [145, { ...base, viewer: { id: null, rounded: true } }],
        "one city": [140, { ...base, areaId: bySlug.get("los-angeles")!.id }],
        "one price": [170, { ...base, home: price, sort: "best" }],
        "a price in one city": [170, { ...base, areaId: bySlug.get("pasadena")!.id, home: price, sort: "best" }],
        "a home with a place": [75, { ...base, home: { areas: place("pasadena", "91104"), facts, id: "home", near: place("pasadena", "91001", "91101", "91103", "91104", "91106", "91107") }, sort: "best" }],
        "every fact, without a place": [300, { ...base, home: { facts, id: "search" }, sort: "best" }],
        "a piece of the map": [120, { ...base, ...list, piece }],
        "a piece of the map with a badge": [150, { ...base, piece, query: { ...EMPTY_SEARCH, badges: ["PRE_APPROVED"] }, sort: "best" }],
        "the buyers of one pin": [25, { ...base, ...list, at: ["pasadena"] }],
        "who came in lately": [30, { ...base, ...list, only: "new", since: new Date(Date.now() - 3 * 86_400_000) }],
        "the numbers of a saved search": [50, { ...base, ...list, areaId: bySlug.get("pasadena")!.id, home: price, only: "here", perPage: 1, since: new Date(Date.now() - 3 * 86_400_000), sort: "new" }],
        "whom a saved search showed": [105, note({ areaId: bySlug.get("los-angeles")!.id, home: price, only: "here" }, popular)],
        "whom it showed, when that is everybody": [110, note({}, everybody)],
        "a home at every price": [50, () => fitsByPrice(viewer, homes[0]!)],
        "all homes of a seller with 50": [420, () => countMatches(viewer, homes)],
        "similar buyers": [40, () => similarBuyers(viewer, open!.id)],
        "similar buyers, for a home": [55, () => similarBuyers(viewer, open!.id, homes[0])],
      };
      const times: Record<string, number> = {};
      const firsts: Record<string, number> = {};
      for (const [name, [, input]] of Object.entries(cases)) {
        const runs: number[] = [];
        for (let run = 0; run < 7; run += 1) {
          const start = performance.now();
          await (typeof input === "function" ? input() : tx.$queryRaw(demandSql(input)));
          runs.push(performance.now() - start);
        }
        firsts[name] = Math.round(runs[0]!);
        times[name] = Math.round(runs.sort((a, b) => a - b)[3]!);
      }
      process.stdout.write(`${Object.entries(times).map(([name, time]) => `${name}: ${time} ms, ${firsts[name]} the first time`).join("\n")}\n`);
      expect(Object.entries(times).filter(([name, time]) => time > 4 * cases[name]![0]).map(([name, time]) => `${name}: ${time} ms, usually ${cases[name]![0]}`)).toEqual([]);
      throw undo;
    }), { maxWait: 20_000, timeout: 170_000 }).catch((error: unknown) => { if (error !== undo) throw error; });
  }, 180_000);
});

/** Made-up buyers, as different as real ones: some places are wanted a hundred times as often as others. */
async function fill(tx: Tx) {
  const { raw, sql } = Prisma;
  const buyers = sql`generate_series(1, 25000) n`;
  const user = sql`('30000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid`;
  const profile = sql`'speed' || lpad(n::text, 20, '0')`;
  for (const statement of [
    // Triggers would check one row at a time what this one statement cannot get wrong.
    sql`SET LOCAL session_replication_role = replica`,
    sql`SELECT setseed(0.42)`,
    sql`INSERT INTO public."User" (id, email, name, roles, status, "updatedAt", "lastActiveAt")
      SELECT ${user}, 'speed' || n || '@test.invalid', 'Sam Speed', ARRAY['BUYER']::public."UserRole"[], 'ACTIVE', now(), now() - (random() * 40) * interval '1 day' FROM ${buyers}`,
    sql`INSERT INTO public."BuyerProfile" (id, "userId", status, "budgetMin", "budgetMax", "homeTypes", "bedroomsMin", "bathroomsMin", "squareFeetMin", "lotSizeMin", "yearBuiltMin",
        conditions, "mustHaves", "niceToHaves", financing, timeline, "publishedAt", "criteriaChangedAt", "lastRefreshedAt", "updatedAt")
      SELECT ${profile}, ${user}, 'ACTIVE',
        CASE WHEN n % 3 > 0 THEN round((400000 + random() * 900000)::numeric, -4) END, round((1300000 + random() * 1500000)::numeric, -4),
        (CASE n % 4 WHEN 0 THEN ARRAY['HOME'] WHEN 1 THEN ARRAY['HOME', 'TOWNHOUSE'] WHEN 2 THEN ARRAY['CONDO'] ELSE ARRAY['HOME', 'CONDO', 'TOWNHOUSE'] END)::public."PropertySubtype"[],
        CASE WHEN n % 5 > 0 THEN 1 + (random() * 4)::integer END, CASE WHEN n % 4 > 0 THEN 1 + (random() * 3)::integer END, CASE WHEN n % 2 > 0 THEN 800 + (random() * 2000)::integer END,
        CASE WHEN n % 6 = 0 THEN 3000 + (random() * 5000)::integer END, CASE WHEN n % 7 = 0 THEN 1940 + (random() * 70)::integer END,
        (CASE WHEN n % 3 > 0 THEN ARRAY['MOVE_IN_READY'] ELSE ARRAY[]::text[] END)::public."HomeCondition"[],
        CASE n % 4 WHEN 0 THEN ARRAY['GARAGE', 'YARD'] WHEN 1 THEN ARRAY['POOL'] ELSE ARRAY[]::text[] END,
        CASE n % 3 WHEN 0 THEN ARRAY['POOL', 'SOLAR', 'VIEW'] WHEN 1 THEN ARRAY['YARD'] ELSE ARRAY[]::text[] END,
        (ARRAY['CASH', 'CONVENTIONAL', 'OTHER', NULL])[1 + n % 4]::public."Financing", (ARRAY['ASAP', 'THREE_MONTHS', 'SIX_MONTHS', 'YEAR', 'FLEXIBLE'])[1 + n % 5]::public."BuyingTimeline",
        came.at, came.at, now() - random() * 60 * interval '1 day', now()
      FROM ${buyers}, LATERAL (SELECT now() - (n % 90) * interval '1 day' AS at) came`,
    sql`INSERT INTO public.buyer_desired_service_areas (buyer_profile_id, service_area_id, position)
      SELECT ${profile}, area.id, row_number() OVER (PARTITION BY n ORDER BY area.id) - 1
      FROM (SELECT DISTINCT n, 1 + floor(power(random(), 2) * 600)::integer AS rank FROM ${buyers}, generate_series(0, 4) place WHERE place <= n % 5) wish
      JOIN (SELECT id, row_number() OVER (ORDER BY md5(slug)) AS rank FROM public.service_areas WHERE active) area USING (rank)`,
    sql`INSERT INTO public."BuyerBadge" (id, "buyerProfileId", "badgeType", status, "coversBudget", "expiresAt", "updatedAt")
      SELECT 'speed' || n || badge, ${profile}, badge::public."BadgeType", 'ACTIVE', CASE WHEN badge = 'PRE_APPROVED' THEN 300000 + n * 100 END, now() + interval '30 days', now()
      FROM ${buyers}, unnest(ARRAY['PRE_APPROVED', 'VERIFIED_IDENTITY']) badge WHERE (n + length(badge)) % 3 = 0`,
    sql`SET LOCAL session_replication_role = origin`,
    ...["BuyerBadge", "BuyerProfile", "User", "buyer_desired_service_areas"].map((table) => sql`ANALYZE public.${raw(`"${table}"`)}`),
  ]) await tx.$executeRaw(statement);
}
