import { beforeEach, describe, expect, it, vi } from "vitest";
import { pauseProfile, publishProfile, saveProfile } from "../buyer/change";
import { isConflict, type Tx } from "../core/db";
import { endDeals } from "../deals/deals";
import { buyer, home, invite, person, seller, sessionUser, undone } from "../test/database";
import { searchDemand } from "./demand";
import { readDemand } from "./demand-query";
import { jobs } from "./jobs";
import { changeMarks } from "./marks";
import { isWatched, savedSearches, searchOpened, watchHome } from "./saved-searches";
import { afterwards, alone, approvedSeller, DEAR, found, QUIET, search, wants } from "./search.test-helper";

vi.mock("./demand-query", async (importOriginal) => {
  const real = await importOriginal<typeof import("./demand-query")>();
  return { ...real, readDemand: vi.fn(real.readDemand) };
});
const reading = vi.mocked(readDemand);
beforeEach(() => { reading.mockClear(); });

const at = (time: string) => new Date(time);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const run = (name: string, now = new Date(), deadline = Date.now() + 20_000) => jobs.find((job) => job.name === name)!.run({ deadline, now });
/**
 * The job goes through everybody's searches, and so does the site that runs on the same computer. When it was there first,
 * alone() may no longer change that one, and the job goes on with the next as it always does.
 */
const tell = (now?: Date, deadline?: number) => run("Tell sellers about new buyers", now, deadline).catch((error: unknown) => { if (!isConflict(error)) throw error; });
const told = async (tx: Tx, userId: string) => (await tx.notification.findMany({ orderBy: { createdAt: "asc" }, where: { type: "SEARCH_ALERT", userId } })).map(({ body, href, title }) => ({ body, href, title }));
const watch = (tx: Tx, userId: string, facts: object = {}) => tx.savedSearch.create({ data: { alert: "INSTANT", checkedAt: ago(20), name: "Quiet", query: `area=${QUIET}&price=${DEAR}`, userId, viewedAt: ago(60), ...facts } });
/** A buyer who came in at this moment. */
const comes = (tx: Tx, when: Date, name = "Ann Test", places = [QUIET], profile: object = {}) => wants(tx, name, places, { criteriaChangedAt: when, publishedAt: when, ...profile });

describe("alerts for a saved search", () => {
  it("come once a day from eight in the morning in Los Angeles, in winter as in summer", () => alone(async (tx) => {
    for (const [yesterday, before, after] of [["2026-12-23T16:10:00Z", "2026-12-24T15:55:00Z", "2026-12-24T16:05:00Z"], ["2026-06-30T15:10:00Z", "2026-07-01T14:55:00Z", "2026-07-01T15:05:00Z"]] as const) {
      const id = await seller(tx);
      await watch(tx, id, { alert: "DAILY", checkedAt: at(yesterday), viewedAt: at(yesterday) });
      await comes(tx, new Date(at(yesterday).getTime() + 3_600_000));
      await tell(at(before));
      expect(await told(tx, id)).toEqual([]);
      await tell(at(after));
      await tell(new Date(at(after).getTime() + 3_600_000));
      expect(await told(tx, id)).toEqual([{ body: "Quiet", href: `/?area=${QUIET}&price=${DEAR}&sort=changed`, title: "1 new buyer matches your search" }]);
      await tx.savedSearch.deleteMany({ where: { userId: id } });
      await tx.buyerProfile.updateMany({ data: { status: "PAUSED" }, where: { user: { name: "Ann Test" } } });
    }
  }));

  it("come for a home that is ready without asking, unless its owner has turned them off", () => alone(async (tx) => {
    const id = await seller(tx);
    const homeId = await home(tx, id, { city: "San Marino", price: DEAR, zip: "91108" });
    const watchIt = () => watchHome(tx, { id: homeId, name: "118 Grove Ave", ownerId: id });
    expect([await isWatched(id, homeId), await watchIt(), await isWatched(id, homeId)]).toEqual([false, true, true]);
    expect((await savedSearches(id)).marks).toMatchObject([{ alert: "DAILY", fresh: 0, key: `home=${homeId}`, name: "Buyers for 118 Grove Ave" }]);
    await tx.savedSearch.updateMany({ data: { checkedAt: ago(48 * 60), viewedAt: ago(48 * 60) }, where: { userId: id } });
    await comes(tx, ago(24 * 60));
    await tell();
    expect(await told(tx, id)).toEqual([{ body: "Buyers for 118 Grove Ave", href: `/?home=${homeId}&sort=changed`, title: "1 new buyer fits your home" }]);

    await tx.savedSearch.updateMany({ data: { alert: "OFF" }, where: { userId: id } });
    expect([await watchIt(), await isWatched(id, homeId)]).toEqual([false, false]);
    expect(await tx.savedSearch.findMany({ select: { alert: true }, where: { userId: id } })).toEqual([{ alert: "OFF" }]);
  }));

  it("come at most every quarter of an hour for who wants to know at once, and tell of nobody twice", () => undone(async (tx) => {
    const id = await seller(tx);
    const { id: search } = await watch(tx, id, { checkedAt: ago(13) });
    const first = await comes(tx, ago(5));
    await tell();
    expect(await told(tx, id)).toEqual([]);

    await tx.savedSearch.update({ data: { checkedAt: ago(14) }, where: { id: search } });
    await tell();
    expect((await told(tx, id)).map(({ title }) => title)).toEqual(["1 new buyer matches your search"]);
    // A new wish brings nobody back who was told about already.
    const later = new Date(Date.now() + 20 * 60_000);
    await tx.buyerProfile.update({ data: { criteriaChangedAt: later }, where: { id: first.profileId } });
    for (const name of ["Bob Test", "Cat Test"]) await comes(tx, later, name);
    await tell(new Date(later.getTime() + 60_000));
    expect((await told(tx, id)).map(({ title }) => title)).toEqual(["3 new buyers match your search"]);
  }));

  it("count everybody who is new since the seller was there, as the page of saved searches does", () => undone(async (tx) => {
    const viewer = (await sessionUser(tx, await seller(tx)))!;
    const { query } = await watch(tx, viewer.id, { checkedAt: ago(200), viewedAt: ago(240) });
    /** What the bell says after a look so many minutes ago, and what the page says. */
    const says = async (minutes: number) => {
      await tell(ago(minutes));
      return [(await told(tx, viewer.id)).map(({ title }) => title), (await savedSearches(viewer.id)).marks[0]!.fresh];
    };
    // Came while the alert was off.
    await comes(tx, ago(220), "Early Test");
    const { profileId } = await comes(tx, ago(185), "Ann Test");
    expect(await says(180)).toEqual([["2 new buyers match your search"], 2]);

    await invite(tx, { profileId, propertyId: await home(tx, viewer.id), sellerId: viewer.id });
    await comes(tx, ago(165), "Bob Test");
    expect(await says(160)).toEqual([["2 new buyers match your search"], 2]);

    await searchOpened(viewer.id, query, ago(150));
    await comes(tx, ago(145), "Cat Test");
    expect(await says(140)).toEqual([["1 new buyer matches your search"], 1]);
  }));

  it("leave out whom the seller hid, blocked or invited before, who does not fit and who is not listed", () => undone(async (tx) => {
    const viewer = (await sessionUser(tx, await seller(tx)))!;
    await watch(tx, viewer.id);
    const some = async (name: string, when = ago(5), profile: object = {}) => comes(tx, when, `${name} Test`, [QUIET], profile);
    const [hidden, blocked, invited] = [await some("Hidden"), await some("Blocked"), await some("Invited")];
    await some("Poor", ago(5), { budgetMax: DEAR - 1 });
    await some("Paused", ago(5), { status: "PAUSED" });
    await changeMarks(viewer, hidden.profileId, { mark: "HIDDEN" });
    await tx.userBlock.create({ data: { blockedUserId: viewer.id, blockerUserId: blocked.userId } });
    const { inviteId } = await invite(tx, { profileId: invited.profileId, propertyId: await home(tx, viewer.id), sellerId: viewer.id });
    await endDeals(tx, { actorId: viewer.id, inviteIds: [inviteId], reason: "WITHDRAWN" });
    await tell();
    expect(await told(tx, viewer.id)).toEqual([]);

    await some("Fits", new Date(Date.now() + 60_000));
    await tell(new Date(Date.now() + 20 * 60_000));
    expect(await told(tx, viewer.id)).toHaveLength(1);
  }));

  it("leave out who stood in the search when the seller last saw it, whatever they change afterwards", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    await watch(tx, viewer.id);
    const [maya, lena] = [await comes(tx, ago(60_000), "Maya Test"), await comes(tx, ago(60_000), "Lena Test")];
    await comes(tx, ago(1), "Late Test");
    const poor = await comes(tx, ago(60_000), "Poor Test", [QUIET], { budgetMax: DEAR - 1 });
    // Seen with the filters and not by the link of the saved search.
    await searchDemand(viewer, search(`price=${DEAR}&area=${QUIET}&sort=budget`));
    await afterwards();
    await saveProfile(maya.userId, "money", { budgetMax: 41_000_000 });
    await pauseProfile(lena.userId);
    await publishProfile(lena.userId);
    await tell();
    expect([await told(tx, viewer.id), (await savedSearches(viewer.id)).marks[0]!.fresh]).toEqual([[], 0]);

    await saveProfile(poor.userId, "money", { budgetMax: 41_000_000 });
    await tell(new Date(Date.now() + 20 * 60_000));
    expect([(await told(tx, viewer.id)).map(({ title }) => title), (await savedSearches(viewer.id)).marks[0]!.fresh]).toEqual([["1 new buyer matches your search"], 1]);
  }));

  it("lead to the new buyers first, however long ago these were published", () => alone(async (tx) => {
    const viewer = await approvedSeller(tx);
    for (let index = 0; index < 26; index += 1) await comes(tx, ago(5_000 + index), "Bob Test");
    const ann = await comes(tx, ago(60_000), "Ann Test", [QUIET], { budgetMax: 1_000_000 });
    const cat = await comes(tx, ago(60_000), "Cat Test");
    await watch(tx, viewer.id);
    await watch(tx, viewer.id, { query: `area=${QUIET}&price=${DEAR}&badges=pre-approved` });
    await saveProfile(ann.userId, "money", { budgetMax: 40_000_000 });
    await tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId: cat.profileId, issuedAt: new Date() } });
    const dan = await comes(tx, ago(30), "Dan Test");
    await tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId: dan.profileId, createdAt: ago(90), issuedAt: new Date() } });
    await tell();
    const first = [];
    for (const { href } of await told(tx, viewer.id)) first.push((await found(viewer, href!.slice(2))).fit[0]);
    expect(first.sort()).toEqual(["Ann", "Cat"]);
  }));

  it("go to sellers who may see buyers and to admins, and to nobody who turned them off", () => undone(async (tx) => {
    const [off, waiting, approved] = [await seller(tx), await person(tx, ["SELLER"]), await seller(tx)];
    const [paused, shut, admin] = [await seller(tx), await seller(tx), await person(tx, ["ADMIN"])];
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: paused } });
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: shut } });
    await watch(tx, off, { alert: "OFF" });
    for (const id of [waiting, approved, paused, shut, admin]) await watch(tx, id);
    await comes(tx, ago(5));
    await tell();
    const counts = [];
    for (const id of [off, waiting, approved, paused, shut, admin]) counts.push((await told(tx, id)).length);
    expect(counts).toEqual([0, 0, 1, 0, 0, 1]);
  }));

  it("come for a badge as well, when the search asks for it", () => undone(async (tx) => {
    const id = await seller(tx);
    const { profileId } = await comes(tx, ago(600));
    await watch(tx, id, { name: "Any" });
    await watch(tx, id, { name: "Approved", query: `area=${QUIET}&price=${DEAR}&badges=pre-approved` });
    await tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId: profileId, issuedAt: new Date() } });
    await tell();
    expect((await told(tx, id)).map(({ body }) => body)).toEqual(["Approved"]);
  }));

  it("say nothing when the home or the place of the search is gone", () => undone(async (tx) => {
    const id = await seller(tx);
    await watch(tx, id, { query: "area=atlantis" });
    await watch(tx, id, { query: `home=${await home(tx, await seller(tx))}` });
    await comes(tx, ago(5));
    await tell();
    expect(await told(tx, id)).toEqual([]);
  }));
});

describe("the run", () => {
  it("goes on when one search cannot be read, and reports it", () => undone(async (tx) => {
    const [broken, fine] = [await seller(tx), await seller(tx)];
    const { id } = await watch(tx, broken, { checkedAt: ago(90) });
    await watch(tx, fine);
    await comes(tx, ago(5));
    const real = reading.getMockImplementation()!;
    reading.mockImplementation(async (input) => { if (input.viewer.id === broken) throw new Error("Broken search."); return real(input); });
    await expect(tell()).rejects.toThrow("Broken search.");
    reading.mockImplementation(real);
    expect([await told(tx, broken), await told(tx, fine)]).toMatchObject([[], [{ body: "Quiet" }]]);
    // It stays due, so the next run tells what this one could not.
    await tell();
    expect(await told(tx, broken)).toHaveLength(1);
    expect((await tx.savedSearch.findUniqueOrThrow({ where: { id } })).checkedAt.getTime()).toBeGreaterThan(ago(5).getTime());
  }));

  it("reports it as well when its time is up before the others had their turn", () => undone(async (tx) => {
    const [broken, fine] = [await seller(tx), await seller(tx)];
    await watch(tx, broken, { checkedAt: at("1999-01-01T00:00:00Z") });
    await watch(tx, fine);
    const [real, clock] = [reading.getMockImplementation()!, Date.now];
    let late = 0;
    const now = vi.spyOn(Date, "now").mockImplementation(() => clock() + late);
    reading.mockImplementation(async () => { late = 60_000; throw new Error("Broken search."); });
    await expect(tell()).rejects.toThrow("Broken search.");
    expect(reading).toHaveBeenCalledTimes(1);
    reading.mockImplementation(real);
    now.mockRestore();
  }));

  it("asks again when the seller opened the search meanwhile", () => undone(async (tx) => {
    const id = await seller(tx);
    const { id: search } = await watch(tx, id);
    await comes(tx, ago(30), "Ann Test");
    await comes(tx, ago(5), "Bob Test");
    const real = reading.getMockImplementation()!;
    let opened = false;
    reading.mockImplementation(async (input) => {
      const row = await real(input);
      if (input.viewer.id === id && !opened) { opened = true; await tx.savedSearch.update({ data: { viewedAt: ago(10) }, where: { id: search } }); }
      return row;
    });
    await tell();
    reading.mockImplementation(real);
    expect((await told(tx, id)).map(({ title }) => title)).toEqual(["1 new buyer matches your search"]);
  }));

  it("drops an answer when the seller changed the search meanwhile", () => undone(async (tx) => {
    const id = await seller(tx);
    const { id: search } = await watch(tx, id);
    await comes(tx, ago(5));
    const real = reading.getMockImplementation()!;
    reading.mockImplementation(async (input) => {
      const row = await real(input);
      if (input.viewer.id === id) await tx.savedSearch.update({ data: { alert: "OFF" }, where: { id: search } });
      return row;
    });
    await tell();
    reading.mockImplementation(real);
    expect(await told(tx, id)).toEqual([]);
    expect(await tx.savedSearchHit.count({ where: { savedSearchId: search } })).toBe(0);
  }));

  it("takes both kinds in turn, so nobody who wants to know at once waits for all the daily ones", () => undone(async (tx) => {
    const [daily, instant] = [await seller(tx), await seller(tx)];
    for (let price = 1; price <= 30; price += 1) await watch(tx, daily, { alert: "DAILY", checkedAt: at("1999-01-01T00:00:00Z"), query: `area=${QUIET}&price=${price}` });
    await watch(tx, instant, { checkedAt: at("2000-01-01T00:00:00Z") });
    await tell();
    expect(reading.mock.calls.findIndex(([{ viewer }]) => viewer.id === instant)).toBeLessThan(2);
    expect(reading.mock.calls.filter(([{ viewer }]) => viewer.id === daily)).toHaveLength(30);
  }));

  it("works off however many there are, unless its time is up", () => undone(async (tx) => {
    const id = await seller(tx);
    for (let price = 1; price <= 27; price += 1) await watch(tx, id, { query: `area=${QUIET}&price=${price}` });
    const left = () => tx.savedSearch.count({ where: { checkedAt: { lt: ago(10) }, userId: id } });
    await tell(undefined, Date.now() - 1);
    expect(await left()).toBe(27);
    await tell();
    expect(await left()).toBe(0);
  }));
});

it("forgets after a month who was shown to whom", () => undone(async (tx) => {
  const [id, { profileId }] = [await seller(tx), await buyer(tx)];
  await tx.$executeRaw`INSERT INTO public."BuyersShown" ("sellerId", day, ids) SELECT ${id}::uuid, current_date - days, ARRAY[${profileId}] FROM unnest(ARRAY[0, 30, 31]) days`;
  expect((await run("Forget who was shown to whom")).forgotten).toBeGreaterThanOrEqual(1);
  expect(await tx.buyersShown.count({ where: { sellerId: id } })).toBe(2);
}));
