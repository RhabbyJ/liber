import { MOST_SAVED, searchKey } from "@liber/validators";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { as, form, home, invite, person, seller, undone } from "../test/database";
import { searchDemand } from "./demand";
import { changeSearch, deleteSearch, saveSearch } from "./saved-actions";
import * as saved from "./saved-searches";
import { savedMarks, searchOpened } from "./saved-searches";
import { afterwards, alone, approvedSeller, DEAR, QUIET, search, wants } from "./search.test-helper";

type Fields = { alert?: string; name?: string; query?: string; viewedAt?: string };
const save = (userId: string, { alert = "DAILY", name = "My search", query = `area=${QUIET}`, ...more }: Fields = {}) => as(userId, () => saveSearch(null, form({ alert, name, query, ...more })));
const change = (userId: string, id: string, { alert = "DAILY", name = "My search" }: Fields = {}) => as(userId, () => changeSearch(null, form({ alert, id, name })));
const remove = (userId: string, id: string) => as(userId, () => deleteSearch(null, form({ id })));
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);
const savedSearches = async (sellerId: string) => (await saved.savedSearches(sellerId)).marks;
const row = (tx: Tx, id: string) => tx.savedSearch.findUniqueOrThrow({ where: { id } });

describe("saving a search", () => {
  it("keeps it once, however its address is written, and under the latest name", () => undone(async (tx) => {
    const id = await seller(tx);
    const first = await save(id, { name: "  Pasadena, 3 bd ", query: "?beds=3&area=pasadena&page=4&sort=new&view=map" });
    expect(first).toMatchObject({ data: { alert: "DAILY", key: "area=pasadena&beds=3", name: "Pasadena, 3 bd" }, ok: true });
    expect(await save(id, { alert: "OFF", name: "Again", query: "area=pasadena&beds=3" })).toMatchObject({ data: { alert: "OFF", id: first.ok && first.data!.id, name: "Again" }, ok: true });
    expect((await savedMarks(id)).marks).toHaveLength(1);
    expect((await savedMarks(await seller(tx))).marks).toEqual([]);
  }));

  it("is for sellers who may see buyers, and only with their own homes", () => undone(async (tx) => {
    const id = await seller(tx);
    const [mine, theirs] = [await home(tx, id), await home(tx, await seller(tx))];
    expect(await save(id, { query: `home=${mine}` })).toMatchObject({ ok: true });
    expect(await save(id, { query: `home=${theirs}` })).toMatchObject({ code: "NOT_FOUND", ok: false });
    expect(await save(id, { query: "area=atlantis&price=900000" })).toMatchObject({ code: "NOT_FOUND", message: "We don't know this place.", ok: false });
    for (const roles of [["BUYER"], ["SELLER"]] as const) expect(await save(await person(tx, [...roles]))).toMatchObject({ code: "NOT_FOUND", ok: false });
    expect(await saveSearch(null, form({ alert: "DAILY", name: "x", query: "" }))).toMatchObject({ code: "SIGNED_OUT", ok: false });
    expect(await save(id, { alert: "HOURLY", name: " " })).toMatchObject({ errors: { alert: "Choose how often to hear about new buyers.", name: "Give the search a name." }, ok: false });
  }));

  it("ends at a number one can still keep an eye on, but what is saved can always be changed", () => undone(async (tx) => {
    const id = await seller(tx);
    await tx.savedSearch.createMany({ data: Array.from({ length: MOST_SAVED }, (_, index) => ({ name: "x", query: `price=${index + 1}`, userId: id })) });
    expect(await save(id)).toMatchObject({ code: "CONFLICT", message: `You have ${MOST_SAVED} saved searches. Delete one you no longer need first.` });
    expect(await save(id, { name: "New name", query: "price=1" })).toMatchObject({ ok: true });
  }));
});

describe("a saved search", () => {
  it("is changed and deleted by its owner only, and deleting twice is no mistake", () => undone(async (tx) => {
    const [mine, other] = [await seller(tx), await seller(tx)];
    const saved = await save(mine);
    const id = saved.ok ? saved.data!.id : "";
    expect(await change(other, id, { name: "Stolen" })).toMatchObject({ code: "NOT_FOUND" });
    expect(await remove(other, id)).toMatchObject({ ok: true });
    expect(await change(mine, id, { alert: "INSTANT", name: "Better" })).toMatchObject({ ok: true });
    expect(await row(tx, id)).toMatchObject({ alert: "INSTANT", name: "Better" });
    expect([await remove(mine, id), await remove(mine, id)]).toMatchObject([{ ok: true }, { ok: true }]);
    expect(await change(mine, id)).toMatchObject({ code: "NOT_FOUND", message: "This search was deleted." });
  }));

  it("tells from now on when its alert is turned on, and goes on where it was when only its pace changes", () => undone(async (tx) => {
    const id = await seller(tx);
    const saved = await save(id, { alert: "OFF" });
    const search = saved.ok ? saved.data!.id : "";
    const old = ago(48);
    const since = async (alert: string, again: () => Promise<unknown>) => {
      await tx.savedSearch.update({ data: { alert: alert as "OFF", checkedAt: old }, where: { id: search } });
      await again();
      return (await row(tx, search)).checkedAt.getTime() > old.getTime();
    };
    expect(await since("OFF", () => change(id, search, { alert: "DAILY" }))).toBe(true);
    expect(await since("OFF", () => save(id, { alert: "INSTANT" }))).toBe(true);
    expect(await since("DAILY", () => change(id, search, { alert: "INSTANT" }))).toBe(false);
  }));

  it("shows how many buyers fit and how many came since it was last opened, also after it was deleted and brought back", () => undone(async (tx) => {
    const id = await seller(tx);
    const query = `area=${QUIET}&price=${DEAR}`;
    const saved = await save(id, { name: "Quiet", query });
    await afterwards();
    await tx.savedSearch.update({ data: { viewedAt: ago(5) }, where: { id: saved.ok ? saved.data!.id : "" } });
    await wants(tx, "Old Test", [QUIET], { criteriaChangedAt: ago(9), publishedAt: ago(9) });
    await wants(tx, "New Test", [QUIET], { criteriaChangedAt: ago(1), publishedAt: ago(1) });
    await wants(tx, "Other Test", ["avalon"]);
    const [facts] = await savedSearches(id);
    expect(facts).toMatchObject({ alert: "DAILY", asks: ["San Marino", "$37M"], fresh: 1, gone: false, key: query, name: "Quiet", total: 2 });

    await remove(id, facts!.id);
    await save(id, { name: "Quiet", query, viewedAt: facts!.viewedAt });
    await afterwards();
    expect((await savedSearches(id))[0]).toMatchObject({ fresh: 1, viewedAt: facts!.viewedAt });
    await searchOpened(await seller(tx), query);
    expect((await savedSearches(id))[0]!.fresh).toBe(1);
    await searchOpened(id, query);
    expect((await savedSearches(id))[0]!.fresh).toBe(0);
    // Nobody can be told about buyers of the future.
    await remove(id, (await savedSearches(id))[0]!.id);
    await save(id, { query, viewedAt: ago(-99).toISOString() });
    expect(new Date((await savedSearches(id))[0]!.viewedAt).getTime()).toBeLessThanOrEqual(Date.now());
  }));

  it("has as new only whom it did not show before and whom the seller never invited, told about or not", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const [query, long] = [`area=${QUIET}&price=${DEAR}`, { criteriaChangedAt: ago(900), publishedAt: ago(900) }];
    const buyers = [];
    for (const name of ["Seen", "Told", "Invited"]) buyers.push(await wants(tx, `${name} Test`, [QUIET], { ...long, ...(name === "Told" ? { budgetMax: 1 } : {}) }));
    const [seen, told, invited] = buyers.map(({ profileId }) => profileId);
    const mark = await save(viewer.id, { name: "Quiet", query, viewedAt: ago(5).toISOString() });
    await afterwards();
    const savedSearchId = mark.ok ? mark.data!.id : "";
    expect(await tx.savedSearchHit.count({ where: { savedSearchId } })).toBe(2);
    await tx.savedSearchHit.deleteMany({ where: { buyerProfileId: invited!, savedSearchId } });
    await invite(tx, { profileId: invited!, propertyId: await home(tx, viewer.id), sellerId: viewer.id });
    await tx.savedSearchHit.create({ data: { buyerProfileId: told!, foundAt: ago(1), savedSearchId } });
    await tx.buyerProfile.updateMany({ data: { budgetMax: 40_000_000, criteriaChangedAt: ago(2) }, where: { id: { in: [seen!, told!, invited!] } } });
    expect((await savedSearches(viewer.id))[0]).toMatchObject({ fresh: 1, total: 3 });

    // The panel of a pin is not the search, and neither is a list that ends because the day's buyers are used up.
    await searchDemand(viewer, search(query), { at: [QUIET] });
    await tx.$executeRaw`UPDATE public."BuyersShown" SET ids = ARRAY(SELECT 'other' || n FROM generate_series(1, 500) n) WHERE "sellerId" = ${viewer.id}::uuid`;
    expect(await searchDemand(viewer, search(query))).toMatchObject({ cards: [], spent: true, total: 3 });
    await afterwards();
    expect((await savedSearches(viewer.id))[0]!.fresh).toBe(1);
    await tx.buyersShown.deleteMany({ where: { sellerId: viewer.id } });
    await searchDemand(viewer, search(query));
    await afterwards();
    expect((await savedSearches(viewer.id))[0]!.fresh).toBe(0);
  }));

  it("counts as opened although its home has no use for one of its filters any more", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    const mine = await home(tx, viewer.id, { city: "San Marino", price: DEAR, zip: "91108" });
    // Two names for one list since the home is land: whoever sees it has opened both.
    const [query, plain] = [`home=${mine}&beds=4`, `home=${mine}`].map((address) => searchKey(search(address)));
    for (const each of [query!, plain!]) await tx.savedSearch.create({ data: { name: "Home", query: each, userId: viewer.id, viewedAt: ago(9) } });
    const fresh = async () => (await savedSearches(viewer.id)).map((mark) => mark.fresh);
    await tx.sellerProperty.update({ data: { bathrooms: null, bedrooms: null, features: [], propertyType: "LAND", squareFeet: null }, where: { id: mine } });
    await wants(tx, "Ann Test", [QUIET], { criteriaChangedAt: ago(1), homeTypes: ["LAND"], publishedAt: ago(1) });
    expect(await fresh()).toEqual([1, 1]);
    await searchDemand(viewer, search(query!));
    await afterwards();
    expect(await fresh()).toEqual([0, 0]);
  }));

  it("covers the islands too when the map showed the whole county", () => undone(async (tx) => {
    const id = await seller(tx);
    await wants(tx, "Isle Test", ["avalon"], { criteriaChangedAt: ago(1), publishedAt: ago(1) });
    const saved = async (map: string) => {
      await save(id, { query: `price=${DEAR}&map=${map}`, viewedAt: ago(5).toISOString() });
      const { asks, fresh, total } = (await savedSearches(id))[0]!;
      return [asks[0], fresh, total > 0];
    };
    expect(await saved("-119,33.6,-117.6,34.9")).toEqual(["Los Angeles County", 1, true]);
    expect(await saved("-118.2,34.1,-118.1,34.2")).toEqual(["Around Pasadena", 0, false]);
  }));

  it("finds nobody once its home or its place is gone, instead of everybody", () => undone(async (tx) => {
    const id = await seller(tx);
    const mine = await home(tx, id);
    await wants(tx, "Ann Test", [QUIET]);
    await save(id, { name: "Home", query: `home=${mine}` });
    await tx.savedSearch.create({ data: { name: "Place", query: "area=atlantis", userId: id, viewedAt: ago(9) } });
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: mine } });
    expect((await savedSearches(id)).map(({ fresh, gone, name }) => [name, gone, fresh]).sort()).toEqual([["Home", true, 0], ["Place", true, 0]]);
  }));
});
