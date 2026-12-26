import { describe, expect, it } from "vitest";
import { buyerWishes, wishesSelect } from "../buyers/facts";
import type { Tx } from "../core/db";
import { blockPerson } from "../deals/deals";
import { buyer, person, refusal, seller, undone } from "../test/database";
import { sessionUser } from "../test/people";
import { changeMarks, marksOf, newsOf, viewsOf, type MarkChange } from "./marks";

const NONE = { hidden: false, note: null, saved: false, viewedAt: null };
const soon = () => new Promise((done) => setTimeout(done, 5));
async function marks(sellerId: string, profileId: string) {
  const { changedAt, hidden, note, saved, viewedAt } = (await marksOf(sellerId, [profileId])).get(profileId)!;
  return { changedAt, hidden, note, saved, viewedAt };
}
const change = async (tx: Tx, viewerId: string, profileId: string, wanted: MarkChange) => changeMarks((await sessionUser(tx, viewerId))!, profileId, wanted);
async function newsFor(tx: Tx, sellerId: string, profileId: string) {
  const { criteriaChangedAt, ...profile } = await tx.buyerProfile.findUniqueOrThrow({ select: { ...wishesSelect, criteriaChangedAt: true }, where: { id: profileId } });
  return newsOf((await marksOf(sellerId, [profileId])).get(profileId)!, criteriaChangedAt, buyerWishes(profile));
}
const pause = (tx: Tx, id: string) => tx.buyerProfile.update({ data: { status: "PAUSED" }, select: { id: true }, where: { id } });

describe("marks", () => {
  it("belong to one seller: saved, noted and hidden show up for nobody else", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const [mine, other] = [await seller(tx), await seller(tx, "Omar Other")];
    expect(await marks(mine, profileId)).toEqual({ ...NONE, changedAt: null });

    await change(tx, mine, profileId, { mark: "SAVED" });
    await change(tx, mine, profileId, { note: "Asked about a Saturday tour." });
    expect(await marks(mine, profileId)).toMatchObject({ ...NONE, note: "Asked about a Saturday tour.", saved: true });
    expect(await marks(other, profileId)).toEqual({ ...NONE, changedAt: null });
  }));

  it("hiding takes somebody off the saved list, saving shows them again, and the note stays", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const mine = await seller(tx);
    await change(tx, mine, profileId, { mark: "SAVED", note: "Call back in May" });
    await change(tx, mine, profileId, { mark: "HIDDEN" });
    expect(await marks(mine, profileId)).toMatchObject({ hidden: true, note: "Call back in May", saved: false });
    await change(tx, mine, profileId, { mark: "SAVED" });
    expect(await marks(mine, profileId)).toMatchObject({ hidden: false, saved: true });
    await change(tx, mine, profileId, { mark: "NONE", note: null });
    expect(await marks(mine, profileId)).toMatchObject(NONE);
  }));

  it("answer with all of them and when they last changed, so a tab learns what another device did, and an older answer never counts", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const mine = await seller(tx);
    const phone = await change(tx, mine, profileId, { note: "Wants a pool" });
    // The clock of the next server may be behind.
    await tx.sellerBuyerMark.updateMany({ data: { updatedAt: new Date(Date.now() + 60_000) }, where: { sellerId: mine } });
    const later = (await marks(mine, profileId))!.changedAt!;
    const laptop = await change(tx, mine, profileId, { mark: "SAVED" });
    expect(laptop).toMatchObject({ note: "Wants a pool", saved: true });
    expect([phone.changedAt! < later, later < laptop.changedAt!]).toEqual([true, true]);
    const { before, ...now } = laptop;
    expect([before, await marks(mine, profileId)]).toEqual([null, now]);
  }));

  it("can be set for a buyer whose budget is from the time when any number was taken, and it is no news afterwards", () => undone(async (tx) => {
    const { profileId } = await buyer(tx, "Bea Billion", { budgetMax: 9_999_999_999 });
    const mine = await seller(tx);
    await change(tx, mine, profileId, { mark: "SAVED", viewed: true });
    expect(await marks(mine, profileId)).toMatchObject({ saved: true });
    await tx.buyerProfile.update({ data: { bedroomsMin: 2, criteriaChangedAt: new Date(Date.now() + 60_000) }, where: { id: profileId } });
    expect(await newsFor(tx, mine, profileId)).toMatchObject({ updatedAt: expect.any(String), was: null });
  }));

  it("a note is only written over by somebody who has seen it", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const mine = await seller(tx);
    const write = async (note: string | null, over?: string[]) => (await change(tx, mine, profileId, { note, over })).note;
    expect(await write("Call in May", [""])).toBe("Call in May");
    expect(await write("Call in May, not before noon", ["Call in May"])).toBe("Call in May, not before noon");
    // Another device still shows the first one.
    expect(await write("Call in May or June", ["Call in May"])).toBe("Call in May, not before noon");
    expect(await write(null, ["Call in May"])).toBe("Call in May, not before noon");
    // The answer to an earlier text got lost: whoever goes on typing knows it all the same.
    expect(await write("Call in June", ["Call in May", "Call in May, not before noon"])).toBe("Call in June");
    expect(await write(null, ["Call in June"])).toBeNull();
    expect(await write("New", ["Call in June"])).toBeNull();
  }));

  it("an undo puts somebody back in the same place of the list, saved or hidden", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const mine = await seller(tx);
    const old = new Date("2026-11-02T10:00:00.000Z");
    const dates = async () => tx.sellerBuyerMark.findFirstOrThrow({ select: { hiddenAt: true, savedAt: true }, where: { buyerProfileId: profileId, sellerId: mine } });
    await change(tx, mine, profileId, { mark: "SAVED" });
    await tx.sellerBuyerMark.updateMany({ data: { savedAt: old }, where: { sellerId: mine } });

    const { before } = await change(tx, mine, profileId, { mark: "NONE" });
    expect(before).toEqual({ at: old.toISOString(), mark: "SAVED" });
    await change(tx, mine, profileId, { mark: "SAVED", since: before!.at });
    expect(await dates()).toEqual({ hiddenAt: null, savedAt: old });
    // Saving once more takes nothing away.
    expect((await change(tx, mine, profileId, { mark: "SAVED" })).before).toBeNull();
    expect((await change(tx, mine, profileId, { mark: "HIDDEN" })).before).toEqual(before);
    await tx.sellerBuyerMark.updateMany({ data: { hiddenAt: old }, where: { sellerId: mine } });
    expect((await change(tx, mine, profileId, { mark: "SAVED" })).before).toEqual({ at: old.toISOString(), mark: "HIDDEN" });
    await change(tx, mine, profileId, { mark: "HIDDEN", since: old.toISOString() });
    expect(await dates()).toEqual({ hiddenAt: old, savedAt: null });
    // Nobody saves in the future.
    await change(tx, mine, profileId, { mark: "SAVED", since: "2999-01-01T00:00:00.000Z" });
    expect((await dates()).savedAt!.getTime()).toBeLessThanOrEqual(Date.now() + 1_000);
  }));

  it("saving twice keeps the place in the list", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const mine = await seller(tx);
    const savedAt = async () => (await tx.sellerBuyerMark.findFirstOrThrow({ select: { savedAt: true }, where: { buyerProfileId: profileId, sellerId: mine } })).savedAt;
    await change(tx, mine, profileId, { mark: "SAVED" });
    const first = await savedAt();
    await soon();
    await change(tx, mine, profileId, { mark: "SAVED" });
    expect(await savedAt()).toEqual(first);
  }));

  it("nobody marks a buyer they may not open, and the answer is the same for one that never existed", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const mine = await seller(tx);
    const outsiders = [await person(tx, ["BUYER"]), userId];
    const wanted: MarkChange[] = [{ mark: "SAVED" }, { mark: "HIDDEN" }, { note: "Hello" }];
    for (const outsider of outsiders) for (const one of wanted) expect(await refusal(tx, () => change(tx, outsider, profileId, one))).toMatchObject({ code: "NOT_FOUND" });
    const refused = await refusal(tx, () => change(tx, mine, "never-existed", { mark: "SAVED" }));

    await blockPerson(tx, { blockedId: mine, blockerId: userId });
    for (const one of [...wanted, { viewed: true }]) {
      const blocked = await refusal(tx, () => change(tx, mine, profileId, one));
      expect({ ...blocked, message: blocked.message }).toEqual({ ...refused, message: refused.message });
    }
    expect(await tx.sellerBuyerMark.count({ where: { buyerProfileId: profileId } })).toBe(0);
  }));

  it("somebody who is gone can be taken off the list, and put back by an undo", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const mine = await seller(tx);
    await change(tx, mine, profileId, { mark: "SAVED" });
    await pause(tx, profileId);
    await change(tx, mine, profileId, { mark: "NONE" });
    expect(await marks(mine, profileId)).toMatchObject({ saved: false });
    await change(tx, mine, profileId, { mark: "SAVED" });
    expect(await marks(mine, profileId)).toMatchObject({ saved: true });
    // Removing what was never there is fine too, and leaves nothing behind.
    const other = await seller(tx, "Omar Other");
    await change(tx, other, profileId, { mark: "NONE" });
    expect(await tx.sellerBuyerMark.count({ where: { sellerId: other } })).toBe(0);
  }));
});

describe("views", () => {
  it("count different sellers, this week and in all, and never who", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    expect(await viewsOf(profileId)).toEqual({ total: 0, week: 0 });
    const [one, two] = [await seller(tx), await seller(tx, "Omar Other")];
    await change(tx, one, profileId, { viewed: true });
    await change(tx, one, profileId, { viewed: true });
    await change(tx, two, profileId, { viewed: true });
    expect(await viewsOf(profileId)).toEqual({ total: 2, week: 2 });
    expect((await marks(one, profileId))?.viewedAt).toMatch(/^\d{4}-/);

    await tx.sellerBuyerMark.updateMany({ data: { lastViewedAt: new Date(Date.now() - 8 * 86_400_000) }, where: { sellerId: two } });
    expect(await viewsOf(profileId)).toEqual({ total: 2, week: 1 });
  }));

  it("answer with the time that counts, and only when something was counted", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const mine = await seller(tx);
    const { viewedAt } = await change(tx, mine, profileId, { viewed: true });
    expect((await marks(mine, profileId))?.viewedAt).toBe(viewedAt);
    await soon();
    expect(await change(tx, mine, profileId, { mark: "SAVED" })).toMatchObject({ saved: true, viewedAt });
    expect(await change(tx, await person(tx, ["ADMIN"]), profileId, { viewed: true })).toEqual({ ...NONE, changedAt: null });
  }));

  it("count for what was on the screen: a wish that changed after the page was read is still news", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const mine = await seller(tx);
    const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 12, minutes));
    const news = async (visit: MarkChange) => {
      await change(tx, mine, profileId, { viewed: true, ...visit });
      return (await newsFor(tx, mine, profileId)).updatedAt;
    };
    await tx.buyerProfile.update({ data: { criteriaChangedAt: at(0) }, where: { id: profileId } });
    expect(await news({ asOf: at(1).toISOString() })).toBeNull();
    await tx.sellerBuyerMark.updateMany({ data: { lastViewedAt: at(1) }, where: { sellerId: mine } });
    await tx.buyerProfile.update({ data: { criteriaChangedAt: at(10) }, where: { id: profileId } });
    expect(await news({ asOf: at(5).toISOString() })).toBe(at(10).toISOString());
    // An even older page takes nothing back, and the new one counts.
    expect(await news({ asOf: at(3).toISOString() })).toBe(at(10).toISOString());
    expect((await marks(mine, profileId))!.viewedAt).toBe(at(5).toISOString());
    expect(await news({ asOf: at(11).toISOString() })).toBeNull();
  }));

  it("remember the highest price and the places, so that the next one says what is new", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const [mine, other] = [await seller(tx), await seller(tx, "Omar Other")];
    const places = new Map((await tx.serviceArea.findMany({ select: { id: true, slug: true }, where: { slug: { in: ["altadena", "burbank", "pasadena"] } } })).map(({ id, slug }) => [slug, id]));
    let minute = 0;
    /** One minute passes for the seller, and one for the buyer. */
    const visit = async (more: MarkChange = {}) => {
      await change(tx, mine, profileId, { viewed: true, ...more });
      await tx.sellerBuyerMark.updateMany({ data: { lastViewedAt: new Date(Date.UTC(2026, 11, 1, 12, minute += 1)) }, where: { sellerId: mine } });
    };
    const wish = async ({ areas, ...data }: { areas?: string[]; bedroomsMin?: number; budgetMax?: number }) => {
      if (areas) {
        await tx.buyerDesiredServiceArea.deleteMany({ where: { buyerProfileId: profileId } });
        await tx.buyerDesiredServiceArea.createMany({ data: areas.map((slug, position) => ({ buyerProfileId: profileId, position, serviceAreaId: places.get(slug)! })) });
      }
      await tx.buyerProfile.update({ data: { ...data, criteriaChangedAt: new Date(Date.UTC(2026, 11, 1, 12, minute += 1)) }, where: { id: profileId } });
    };
    const was = async (sellerId = mine) => (await newsFor(tx, sellerId, profileId)).was;

    await wish({ areas: ["pasadena"], budgetMax: 850_000 });
    expect(await was()).toBeNull(); // Never looked.
    await visit();
    expect(await was()).toBeNull();
    await wish({ areas: ["altadena", "pasadena"], budgetMax: 900_000 });
    expect(await was()).toEqual({ areas: ["Altadena"], budgetMax: 850_000 });
    expect(await was(other)).toBeNull();
    // Another change before the next visit: what counts is what this seller saw.
    await wish({ areas: ["altadena", "burbank"] });
    expect(await was()).toEqual({ areas: ["Altadena", "Burbank"], budgetMax: 850_000 });
    await wish({ budgetMax: 850_000 });
    expect(await was()).toEqual({ areas: ["Altadena", "Burbank"], budgetMax: null });
    // Saving, hiding and noting is not looking.
    await change(tx, mine, profileId, { mark: "SAVED", note: "Call in May" });
    expect(await was()).toEqual({ areas: ["Altadena", "Burbank"], budgetMax: null });
    await visit();
    expect(await was()).toBeNull();

    // Of other wishes, and of a place that is gone, it only says that something is new.
    await wish({ areas: ["altadena"], bedroomsMin: 5 });
    expect(await newsFor(tx, mine, profileId)).toEqual({ updatedAt: expect.any(String), was: null });
    await visit();

    // The page had been read before the change: nobody knows what was on it.
    await wish({ budgetMax: 700_000 });
    await change(tx, mine, profileId, { asOf: new Date(Date.UTC(2026, 11, 1, 12, minute, -1)).toISOString(), viewed: true });
    expect(await newsFor(tx, mine, profileId)).toEqual({ updatedAt: expect.any(String), was: null });
  }));

  it("leave out saving without opening, and everybody who is not a seller", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    await change(tx, await seller(tx), profileId, { mark: "SAVED" });
    const admin = await person(tx, ["ADMIN"]);
    await change(tx, admin, profileId, { viewed: true });
    expect(await viewsOf(profileId)).toEqual({ total: 0, week: 0 });
    expect(await tx.sellerBuyerMark.count({ where: { sellerId: admin } })).toBe(0);
  }));

  it("stay as they are when a seller blocks the buyer or is suspended: a smaller number would tell", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const mine = await seller(tx);
    await change(tx, mine, profileId, { viewed: true });
    await blockPerson(tx, { blockedId: userId, blockerId: mine });
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: mine } });
    expect(await viewsOf(profileId)).toEqual({ total: 1, week: 1 });
  }));
});
