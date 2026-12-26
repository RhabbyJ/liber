import { describe, expect, it } from "vitest";
import { PRICE_STOPS } from "../../lib/price-stops";
import { fitsAt, mostFits } from "../../lib/search-curve";
import type { SessionUser } from "../authz";
import { buyer, home, seller } from "../test/database";
import { searchDemand } from "./demand";
import { limitSearches } from "./limits";
import { changeMarks } from "./marks";
import { countMatches, fitsByPrice } from "./matches";
import { numbers } from "./numbers.test-helper";
import { alone, approvedSeller, QUIET, search, wants } from "./search.test-helper";

describe("how many buyers a home fits", () => {
  it("is what the map finds for it, for every home of a seller and nobody else's", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const hidden = await buyer(tx);
    await changeMarks(viewer, hidden.profileId, { mark: "HIDDEN" });
    const homes = [
      await home(tx, viewer.id), await home(tx, viewer.id, { lat: 34.16, lng: -118.14, price: 1_250_000, squareFeet: 1_400 }), await home(tx, viewer.id, { bathrooms: null, bedrooms: null, price: null, squareFeet: null }),
      await home(tx, viewer.id, { city: "Long Beach", price: 700_000, propertyType: "CONDO", zip: "90802" }), await home(tx, viewer.id, { bathrooms: null, bedrooms: null, propertyType: "LAND", squareFeet: null }),
      await home(tx, viewer.id, { city: "Nowhere", zip: "00000" }),
    ];
    const theirs = await home(tx, await seller(tx));
    const counts = (await countMatches(viewer, [...homes, theirs]))!;
    for (const id of homes) {
      const { close, total } = await searchDemand(viewer, search(`home=${id}`));
      expect([id, counts.get(id)]).toEqual([id, { close, exact: total }]);
    }
    expect(counts.get(homes[0]!)!.exact).toBeGreaterThan(0);
    expect(counts.get(theirs)).toEqual({ close: 0, exact: 0 });
    expect(await countMatches(viewer, [])).toEqual(new Map());
  }));

  it("goes by rounded budgets until the seller is approved, on the map as well, which shows no more than before", () => alone(async (tx) => {
    const approved = await approvedSeller(tx);
    // $1,010,000 is "up to $1,050,000" in a preview.
    await wants(tx, "Maya", [QUIET], { budgetMax: 1_010_000, budgetMin: null });
    const id = await home(tx, approved.id, { city: "San Marino", price: 1_040_000, zip: "91108" });
    const counted = async (viewer: SessionUser) => [(await countMatches(viewer, [id]))?.get(id)?.exact, (await searchDemand(viewer, search(`home=${id}`))).total];
    expect(await counted(approved)).toEqual([0, 0]);
    const waiting = { ...approved, sellerStatus: "PENDING" as const };
    expect(await counted(waiting)).toEqual([1, 1]);
    const answer = await searchDemand(waiting, search(`home=${id}&financing=CASH&within=NOW`));
    expect(answer).toMatchObject({ cards: null, fits: 1, gone: [], total: 1 });
    expect(answer.previews![0]!.person.name).toMatch(/^Maya/);
    // On hold: not a number, and their home is no home there.
    const held = { ...approved, sellerStatus: "SUSPENDED" as const };
    expect(await countMatches(held, [id])).toBeNull();
    expect((await searchDemand(held, search(`home=${id}`))).total).toBe((await searchDemand(held, search(""))).total);
    // Nor for a home of somebody else.
    expect(await searchDemand(await approvedSeller(tx).then((other) => ({ ...other, sellerStatus: "PENDING" as const })), search(`home=${id}`))).toMatchObject({ gone: ["home"] });
  }));
});

describe("how many buyers fit while a price is chosen", () => {
  it("is what the home says once that price is saved: on a bar, between two bars, and at both ends of a budget", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const next = numbers(23);
    const amount = () => Math.round(400_000 + next() * 1_400_000);
    const budgets: [low: number | null, high: number][] = [
      // One price only, two bars with nobody's money in between, cents, and more than the last bar.
      [650_000, 650_000], [805_000, 840_000], [812_000.5, 812_900.25], [11_000_000, 15_000_000],
      ...Array.from({ length: 36 }, (_, index): [number | null, number] => { const [a, b] = [amount(), amount()]; return [index % 4 ? Math.min(a, b) : null, Math.max(a, b)]; }),
    ];
    for (const [index, [budgetMin, budgetMax]] of budgets.entries()) {
      await buyer(tx, "Ann Test", { bedroomsMin: index % 3 === 1 ? 4 : null, budgetMax, budgetMin, homeTypes: index % 5 === 4 ? ["CONDO"] : ["HOME", "LAND"] });
    }
    const [hidden, blocked] = [await buyer(tx), await buyer(tx)];
    await changeMarks(viewer, hidden.profileId, { mark: "HIDDEN" });
    await tx.userBlock.create({ data: { blockedUserId: viewer.id, blockerUserId: blocked.userId } });

    for (const facts of [{}, { bedrooms: 4, price: null }, { bathrooms: null, bedrooms: null, propertyType: "LAND", squareFeet: null }]) {
      const id = await home(tx, viewer.id, facts);
      const steps = (await fitsByPrice(viewer, id))!;
      const most = mostFits(steps)!;
      const prices = [
        ...PRICE_STOPS.slice(6).filter((_, index) => index % 4 === 0).flatMap((stop) => [stop, stop + 12_345]),
        ...budgets.slice(0, 7).flatMap(([low, high]) => [Math.floor(low ?? 0) - 1, Math.floor(low ?? 0), Math.floor(high), Math.floor(high) + 1]).filter((price) => price > 0),
        most.price, most.price + 1, 100_000_000,
      ];
      const saved: [price: number, buyers: number][] = [];
      for (const price of prices) {
        await tx.sellerProperty.update({ data: { price }, where: { id } });
        saved.push([price, (await countMatches(viewer, [id]))!.get(id)!.exact]);
      }
      expect(prices.map((price) => [price, fitsAt(steps, price)])).toEqual(saved);
      const [top, above] = saved.slice(-3);
      expect(top).toEqual([most.price, Math.max(...saved.map(([, buyers]) => buyers))]);
      expect(above![1]).toBeLessThan(most.buyers);
      expect(new Set(saved.map(([, buyers]) => buyers)).size).toBeGreaterThan(8);
      // Which price is saved at the moment makes no difference.
      expect(await fitsByPrice(viewer, id)).toEqual(steps);
    }
  }));

  it("is told only to an approved seller, about a home of their own that is somewhere", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    await buyer(tx);
    const mine = await home(tx, viewer.id);
    expect(fitsAt((await fitsByPrice(viewer, mine))!, 1_100_000)).toBeGreaterThan(0);
    expect(await fitsByPrice(viewer, await home(tx, viewer.id, { city: "San Marino", zip: "91108" }))).toEqual([]);
    const nothing = [
      await fitsByPrice(await approvedSeller(tx), mine), await fitsByPrice({ ...viewer, sellerStatus: "PENDING" }, mine), await fitsByPrice({ ...viewer, sellerStatus: "SUSPENDED" }, mine),
      await fitsByPrice(viewer, await home(tx, viewer.id, { archivedAt: new Date() })), await fitsByPrice(viewer, await home(tx, viewer.id, { city: "Nowhere", zip: "00000" })), await fitsByPrice(viewer, "nobody"),
    ];
    expect(nothing).toEqual(nothing.map(() => null));
  }));

  it("counts as one search, and is left out when there were too many", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const mine = await home(tx, viewer.id);
    for (let count = 0; count < 599; count += 1) await limitSearches({ viewer });
    expect(await fitsByPrice(viewer, mine)).not.toBeNull();
    expect(await fitsByPrice(viewer, mine)).toBeNull();
  }));
});
