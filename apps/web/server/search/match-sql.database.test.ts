import { prisma, Prisma } from "@liber/db";
import { HOME_CONDITIONS, HOME_FEATURES, HOME_TYPES, valuesOf } from "@liber/validators";
import { describe, expect, it } from "vitest";
import { howFarOff, matchHome, type HomeToMatch, type MatchKey, type Wishes } from "../../lib/match";
import { closeMatch, homeRows, howFarOff as howFarOffSql, matchColumns, MISSED, type HomeInSearch } from "./match-sql";
import { numbers } from "./numbers.test-helper";

const { sql } = Prisma;
type Facts = Omit<HomeToMatch, "inArea">;
type Told = Omit<Wishes, "areas">;
/** Whether the buyer wants the place the home lies in (true), one close to it (false), or neither (null). */
type Place = boolean | null;
type Pair = { asked: number; buyer: number; close: boolean; home: number; missed: number; nice: number; off: number };

const silent: Facts = { baths: null, beds: null, condition: null, features: [], lotSize: null, price: null, squareFeet: null, type: null, yearBuilt: null };
const open: Told = {
  bathroomsMin: null, bedroomsMin: null, budgetMax: null, budgetMin: null, conditions: [], homeTypes: [], lotSizeMax: null, lotSizeMin: null, mustHaves: [], niceToHaves: [],
  squareFeetMax: null, squareFeetMin: null, yearBuiltMin: null,
};

/** What the database says about every home and every buyer. */
function compare(homes: (HomeInSearch & { places?: Place[] })[], buyers: Told[]) {
  const profiles = buyers.map((buyer, index) => ({ ...buyer, id: String(index) }));
  const places = homes.flatMap(({ id, places }) => (places ?? []).flatMap((inside, buyer) => (inside === null ? [] : [{ buyer: String(buyer), home: id, inside }])));
  const [high, low] = [sql`profile."budgetMax"::float8`, sql`profile."budgetMin"::float8`];
  return prisma.$queryRaw<Pair[]>`
    WITH home AS MATERIALIZED (${homeRows(homes)})
    SELECT home.id::integer AS home, profile.id::integer AS buyer, matched.missed, matched.asked, matched.nice, ${closeMatch(sql`matched.missed`, sql`matched.far`)} AS close,
      ${howFarOffSql({ high, low, missed: sql`matched.missed`, price: sql`home.price` })}::float8 AS off
    FROM jsonb_populate_recordset(NULL::public."BuyerProfile", ${JSON.stringify(profiles)}::jsonb) profile CROSS JOIN home
    LEFT JOIN jsonb_to_recordset(${JSON.stringify(places)}::jsonb) AS placed(buyer text, home text, inside boolean) ON placed.buyer = profile.id AND placed.home = home.id
    CROSS JOIN LATERAL (SELECT ${matchColumns(homes, { high, low, rank: true })}) matched`;
}

describe("the rules in the database", () => {
  it("are those of lib/match.ts, for whatever homes and buyers there are", async () => {
    const next = numbers(41);
    const one = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
    const maybe = <T>(chance: number, value: () => T) => (next() < chance ? value() : null);
    const some = <T>(list: readonly T[], most: number) => list.filter(() => next() < (next() * most) / list.length);
    const between = (from: number, to: number, step: number) => from + Math.floor(next() * ((to - from) / step + 1)) * step;
    const range = (chance: number, value: () => number) => { const [a, b] = [value(), value()]; return [maybe(chance, () => Math.min(a, b)), maybe(chance, () => Math.max(a, b))] as const; };
    const [types, conditions, features] = [valuesOf(HOME_TYPES), valuesOf(HOME_CONDITIONS), valuesOf(HOME_FEATURES)];

    const buyers = Array.from({ length: 260 }, (): Told => {
      const [[budgetMin, budgetMax], [squareFeetMin, squareFeetMax], [lotSizeMin, lotSizeMax]] = [range(0.7, () => between(300_000, 2_000_000, 50_000)), range(0.4, () => between(800, 3_000, 100)), range(0.3, () => between(2_000, 12_000, 500))];
      return {
        bathroomsMin: maybe(0.6, () => between(1, 4, 0.5)), bedroomsMin: maybe(0.7, () => between(0, 5, 1)), budgetMax, budgetMin, conditions: some(conditions, 2), homeTypes: some(types, 4),
        lotSizeMax, lotSizeMin, mustHaves: some(features, 4), niceToHaves: some(features, 5), squareFeetMax, squareFeetMin, yearBuiltMin: maybe(0.3, () => between(1920, 2020, 10)),
      };
    });
    const homes = Array.from({ length: 60 }, (_, index) => ({
      // An id nobody reads, but a home with a place has one.
      areas: index % 3 ? new Set(["x"]) : undefined, id: String(index), places: buyers.map(() => one([true, false, null])),
      facts: {
        baths: maybe(0.8, () => between(1, 4, 0.5)), beds: maybe(0.8, () => between(0, 5, 1)), condition: maybe(0.5, () => one(conditions)), features: next() < 0.6 ? some(features, 8) : [],
        lotSize: maybe(0.5, () => between(2_000, 12_000, 500)), price: maybe(0.8, () => between(300_000, 2_000_000, 50_000)), squareFeet: maybe(0.7, () => between(800, 3_000, 100)),
        type: maybe(0.9, () => one(types)), yearBuilt: maybe(0.6, () => between(1920, 2020, 10)),
      } satisfies Facts,
    }));

    const wanted = (home: (typeof homes)[number], buyer: number) => {
      const lines = matchHome({ ...home.facts, inArea: home.areas ? home.places[buyer] === true : null }, { ...buyers[buyer]!, areas: [{ id: "x", name: "X", slug: "x" }] });
      const misses = lines.filter(({ result }) => result === "misses");
      const missed = misses.reduce((sum, { key }) => sum + MISSED[key as Exclude<MatchKey, "nice">], 0);
      return {
        asked: lines.filter(({ result }) => result === "fits" || result === "misses").length, buyer, home: Number(home.id), missed,
        nice: lines.find(({ key }) => key === "nice")?.nice ?? 0, off: howFarOff(lines), single: misses.length === 1,
      };
    };
    // All together, as for a list of homes, and each by itself, as in a search: there the rules for unknown facts are left out.
    const together = await compare(homes, buyers);
    const apart = (await Promise.all(homes.slice(0, 20).map((home) => compare([home], buyers)))).flat();
    expect([together.length, apart.length]).toEqual([60 * 260, 20 * 260]);
    for (const { close, off, ...pair } of [...together, ...apart]) {
      const { off: wantedOff, single, ...rules } = wanted(homes[pair.home]!, pair.buyer);
      expect(pair).toEqual(rules);
      if (close) expect(single).toBe(true);
      // Nobody sorts those who miss more than a list shows.
      if (close || !pair.missed) expect(off).toBeCloseTo(wantedOff, 9);
    }
    expect(together.filter(({ missed }) => missed === 0).length).toBeGreaterThan(100);
    expect(together.filter(({ close }) => close).length).toBeGreaterThan(100);
  });

  it("call it a close match when one wish is missed by a little", async () => {
    const cases: [Partial<Facts>, Partial<Told>, boolean][] = [
      [{ price: 1_100_000 }, { budgetMax: 1_000_000 }, true], [{ price: 1_100_001 }, { budgetMax: 1_000_000 }, false],
      [{ price: 900_000 }, { budgetMin: 1_000_000 }, true], [{ price: 899_999 }, { budgetMin: 1_000_000 }, false],
      [{ beds: 2 }, { bedroomsMin: 3 }, true], [{ beds: 1 }, { bedroomsMin: 3 }, false],
      [{ baths: 1.5 }, { bathroomsMin: 2.5 }, true], [{ baths: 1 }, { bathroomsMin: 2.5 }, false],
      [{ squareFeet: 1_350 }, { squareFeetMin: 1_500 }, true], [{ squareFeet: 1_349 }, { squareFeetMin: 1_500 }, false],
      [{ squareFeet: 2_200 }, { squareFeetMax: 2_000 }, true], [{ squareFeet: 2_201 }, { squareFeetMax: 2_000 }, false],
      [{ lotSize: 5_400 }, { lotSizeMin: 6_000 }, true], [{ lotSize: 5_399 }, { lotSizeMin: 6_000 }, false],
      [{ yearBuilt: 1980 }, { yearBuiltMin: 1990 }, true], [{ yearBuilt: 1979 }, { yearBuiltMin: 1990 }, false],
      [{ condition: "MILD_FIXER" }, { conditions: ["MOVE_IN_READY"] }, true], [{ condition: "FIXER" }, { conditions: ["MOVE_IN_READY"] }, false],
      [{ features: ["POOL"] }, { mustHaves: ["GARAGE", "POOL"] }, true], [{ features: ["POOL"] }, { mustHaves: ["GARAGE", "YARD"] }, false],
      [{ type: "CONDO" }, { homeTypes: ["HOME"] }, false],
      // Two at once, and none at all.
      [{ beds: 2, price: 1_050_000 }, { bedroomsMin: 3, budgetMax: 1_000_000 }, false], [{ beds: 3, price: 1_000_000 }, { bedroomsMin: 3, budgetMax: 1_000_000 }, false],
    ];
    const rows = await compare(cases.map(([facts], index) => ({ facts: { ...silent, ...facts }, id: String(index) })), cases.map(([, wishes]) => ({ ...open, ...wishes })));
    expect(rows.filter(({ buyer, home }) => buyer === home).sort((a, b) => a.home - b.home).map(({ close }) => close)).toEqual(cases.map(([, , close]) => close));

    const placed = await compare([{ areas: new Set(["x"]), facts: silent, id: "0", places: [true, false, null] }], [open, open, open]);
    expect(placed.sort((a, b) => a.buyer - b.buyer).map(({ close, missed }) => [missed, close])).toEqual([[0, false], [MISSED.area, true], [MISSED.area, false]]);
  });
});
