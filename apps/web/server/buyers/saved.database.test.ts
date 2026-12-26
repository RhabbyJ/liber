import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { blockPerson } from "../deals/deals";
import { changeMarks, marksOf, type MarkChange } from "../search/marks";
import { buyer, home, invite, seller, undone } from "../test/database";
import { sessionUser } from "../test/people";
import { comparedBuyers, hiddenBuyers, savedBuyers, viewedBuyers } from "./saved";

const FIRST = { most: 24 };
const mark = async (tx: Tx, viewerId: string, profileId: string, change: MarkChange) => {
  await changeMarks((await sessionUser(tx, viewerId))!, profileId, change);
  await new Promise((done) => setTimeout(done, 3)); // so that one is really later than the other
};
const namesOf = (list: { person: { name: string } }[]) => list.map(({ person }) => person.name);

describe("saved buyers", () => {
  it("are this person's own, the last one first, with their note", () => undone(async (tx) => {
    const [mine, other] = [await seller(tx), await seller(tx, "Omar Other")];
    const [ada, ben] = [await buyer(tx, "Ada Adler"), await buyer(tx, "Ben Berg")];
    await mark(tx, mine, ada.profileId, { mark: "SAVED", note: "Call in May" });
    await mark(tx, mine, ben.profileId, { mark: "SAVED" });
    await mark(tx, other, ada.profileId, { mark: "SAVED" });
    const { cards, gone, ids } = await savedBuyers(mine, FIRST);
    expect([namesOf(cards), gone, ids]).toEqual([["Ben B.", "Ada A."], [], [ben.profileId, ada.profileId]]);
    expect(cards.map(({ note, saved }) => ({ note, saved }))).toEqual([{ note: null, saved: true }, { note: "Call in May", saved: true }]);
    // Whoever is further down is known by id, so that one can go through all of them.
    expect(await savedBuyers(mine, { most: 1 })).toMatchObject({ cards: [{ person: { name: "Ben B." } }], ids });
    const chosen = await savedBuyers(mine, { most: 1, through: [ada.profileId] });
    expect(namesOf(chosen.cards)).toEqual(["Ben B.", "Ada A."]);
  }));

  it("can be sorted by budget, and by how well a home fits", () => undone(async (tx) => {
    const mine = await seller(tx);
    const homeId = await home(tx, mine, { bedrooms: 3, price: 1_000_000 });
    const near = await buyer(tx, "Ada Adler", { bedroomsMin: 4, budgetMax: 1_100_000 });
    const fits = await buyer(tx, "Ben Berg", { bedroomsMin: 3, budgetMax: 1_050_000 });
    const far = await buyer(tx, "Cem Can", { bedroomsMin: 5, budgetMax: 900_000 });
    for (const { profileId } of [near, fits, far]) await mark(tx, mine, profileId, { mark: "SAVED" });
    expect(namesOf((await savedBuyers(mine, { most: 24, sort: "budget" })).cards)).toEqual(["Ada A.", "Ben B.", "Cem C."]);
    const best = await savedBuyers(mine, { homeId, most: 2, sort: "fit" });
    expect([namesOf(best.cards), best.ids]).toEqual([["Ben B.", "Ada A."], [fits.profileId, near.profileId, far.profileId]]);
    // However they are sorted, every card says how the home fits. Without a home there is nothing to sort by.
    expect((await savedBuyers(mine, { homeId, most: 24 })).cards.map(({ match }) => (match ?? []).length > 0)).toEqual([true, true, true]);
    expect(namesOf((await savedBuyers(mine, { most: 24, sort: "fit" })).cards)).toEqual(["Cem C.", "Ben B.", "Ada A."]);
  }));

  it("keep whoever cannot be opened any more, with the name and nothing else, whatever the reason", () => undone(async (tx) => {
    const mine = await seller(tx);
    const people = await Promise.all(["Ada Adler", "Ben Berg", "Cem Can", "Dea Dorn"].map((name) => buyer(tx, name)));
    for (const { profileId } of people) await mark(tx, mine, profileId, { mark: "SAVED" });
    const [paused, hidden, suspended, blocking] = people;
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: paused!.profileId } });
    await tx.buyerProfile.update({ data: { hiddenAt: new Date() }, where: { id: hidden!.profileId } });
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: suspended!.userId } });
    await blockPerson(tx, { blockedId: mine, blockerId: blocking!.userId });

    const { cards, gone, ids } = await savedBuyers(mine, FIRST);
    expect([cards, ids]).toEqual([[], []]);
    expect(namesOf(gone).sort()).toEqual(["Ada A.", "Ben B.", "Cem C.", "Dea D."]);
    for (const one of gone) expect(one).toEqual({ changedAt: one.changedAt, id: one.id, note: null, open: false, person: one.person });
  }));

  it("set somebody apart who paused in the middle of a conversation, and still lead to their page", () => undone(async (tx) => {
    const mine = await seller(tx);
    const { profileId } = await buyer(tx);
    await invite(tx, { profileId, propertyId: await home(tx, mine), sellerId: mine });
    await mark(tx, mine, profileId, { mark: "SAVED" });
    expect((await savedBuyers(mine, FIRST)).ids).toEqual([profileId]);
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    expect(await savedBuyers(mine, FIRST)).toMatchObject({ cards: [], gone: [{ id: profileId, open: true }], ids: [] });
  }));

  it("leave out whoever the seller blocked", () => undone(async (tx) => {
    const mine = await seller(tx);
    const { profileId, userId } = await buyer(tx);
    await mark(tx, mine, profileId, { mark: "SAVED" });
    await blockPerson(tx, { blockedId: userId, blockerId: mine });
    expect(await savedBuyers(mine, FIRST)).toEqual({ cards: [], gone: [], ids: [] });
  }));
});

describe("buyers side by side", () => {
  it("are the chosen ones who are looking now, also when something is still open with somebody who paused", () => undone(async (tx) => {
    const mine = await seller(tx);
    const homeId = await home(tx, mine);
    const [ada, ben, cem] = [await buyer(tx, "Ada Adler"), await buyer(tx, "Ben Berg"), await buyer(tx, "Cem Can")];
    const ids = [cem, ada, ben].map(({ profileId }) => profileId);
    await invite(tx, { profileId: ada.profileId, propertyId: homeId, sellerId: mine });
    expect(namesOf(await comparedBuyers(mine, ids, homeId))).toEqual(["Cem C.", "Ada A.", "Ben B."]);
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: ada.profileId } });
    await blockPerson(tx, { blockedId: mine, blockerId: ben.userId });
    expect(namesOf(await comparedBuyers(mine, ids, homeId))).toEqual(["Cem C."]);
  }));
});

describe("viewed buyers", () => {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

  it("are the ones this seller opened, the last one first, whether they saved them or not", () => undone(async (tx) => {
    const [mine, other] = [await seller(tx), await seller(tx, "Omar Other")];
    const [ada, ben, cem] = [await buyer(tx, "Ada Adler"), await buyer(tx, "Ben Berg"), await buyer(tx, "Cem Can")];
    await mark(tx, mine, ada.profileId, { viewed: true });
    await mark(tx, mine, ben.profileId, { mark: "SAVED", viewed: true });
    await mark(tx, mine, cem.profileId, { mark: "SAVED" }); // from the list, without opening
    await mark(tx, other, cem.profileId, { viewed: true });
    expect(await viewedBuyers(mine, FIRST)).toMatchObject({ cards: [{ person: { name: "Ben B." }, saved: true }, { person: { name: "Ada A." }, saved: false }], full: false, gone: [], ids: [ben.profileId, ada.profileId] });
    await mark(tx, mine, ada.profileId, { viewed: true });
    expect(namesOf((await viewedBuyers(mine, FIRST)).cards)).toEqual(["Ada A.", "Ben B."]);
    expect(namesOf((await viewedBuyers(mine, { most: 1 })).cards)).toEqual(["Ada A."]);
    expect(namesOf((await viewedBuyers(mine, { most: 1, through: [ben.profileId] })).cards)).toEqual(["Ada A.", "Ben B."]);
  }));

  it("go back a month and no further, and not beyond three hundred", () => undone(async (tx) => {
    const mine = await seller(tx);
    const [fresh, old] = [await buyer(tx, "Ada Adler"), await buyer(tx, "Ben Berg")];
    await tx.sellerBuyerMark.createMany({ data: [{ buyerProfileId: fresh.profileId, lastViewedAt: ago(29), sellerId: mine }, { buyerProfileId: old.profileId, lastViewedAt: ago(31), sellerId: mine }] });
    expect(namesOf((await viewedBuyers(mine, FIRST)).cards)).toEqual(["Ada A."]);
    // What somebody wrote down is meant for later. Whoever they hid stays hidden.
    const [noted, hid] = [await buyer(tx, "Cem Can"), await buyer(tx, "Dea Dorn")];
    await tx.sellerBuyerMark.createMany({ data: [
      { buyerProfileId: noted.profileId, lastViewedAt: ago(90), note: "Sells her condo first, call in February", sellerId: mine },
      { buyerProfileId: hid.profileId, hiddenAt: ago(80), lastViewedAt: ago(90), note: "Rude", sellerId: mine },
    ] });
    expect(namesOf((await viewedBuyers(mine, FIRST)).cards)).toEqual(["Ada A.", "Cem C."]);
    const people = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO auth.users (id, email, aud, role) SELECT gen_random_uuid(), n || '@many.invalid', 'authenticated', 'authenticated' FROM generate_series(1, 304) n RETURNING id`;
    await tx.user.updateMany({ data: { name: "Test Person", roles: ["BUYER"] }, where: { id: { in: people.map(({ id }) => id) } } });
    const many = await tx.buyerProfile.createManyAndReturn({
      data: people.map(({ id: userId }) => ({ budgetMax: 1_000_000, homeTypes: ["HOME" as const], publishedAt: new Date(), status: "ACTIVE" as const, userId })), select: { id: true },
    });
    const { serviceAreaId } = await tx.buyerDesiredServiceArea.findFirstOrThrow({ where: { buyerProfileId: fresh.profileId } });
    await tx.buyerDesiredServiceArea.createMany({ data: many.map(({ id }) => ({ buyerProfileId: id, position: 0, serviceAreaId })) });
    await tx.sellerBuyerMark.createMany({ data: many.map(({ id }, minutes) => ({ buyerProfileId: id, lastViewedAt: ago(minutes / 1_440), sellerId: mine })) });
    const { cards, full, gone, ids } = await viewedBuyers(mine, { most: 24 });
    expect([cards.length, full, gone.length, ids.length]).toEqual([24, true, 0, 300]);
    expect(ids).not.toContain(fresh.profileId);
  }));

  it("leave out whom the seller hid or blocked, and set the ones apart who cannot be found, all alike", () => undone(async (tx) => {
    const mine = await seller(tx);
    const people = await Promise.all(["Ada Adler", "Ben Berg", "Cem Can", "Dea Dorn", "Eli Eck", "Fay Fox"].map((name) => buyer(tx, name)));
    for (const { profileId } of people) await mark(tx, mine, profileId, { viewed: true });
    const [hidden, blocked, paused, review, suspended, blocking] = people;
    await mark(tx, mine, hidden!.profileId, { mark: "HIDDEN" });
    await blockPerson(tx, { blockedId: blocked!.userId, blockerId: mine });
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: paused!.profileId } });
    await tx.buyerProfile.update({ data: { hiddenAt: new Date() }, where: { id: review!.profileId } });
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: suspended!.userId } });
    await blockPerson(tx, { blockedId: mine, blockerId: blocking!.userId });

    const { cards, gone, ids } = await viewedBuyers(mine, FIRST);
    expect([cards, ids]).toEqual([[], []]);
    expect(namesOf(gone).sort()).toEqual(["Cem C.", "Dea D.", "Eli E.", "Fay F."]);
    for (const one of gone) expect(one).toEqual({ changedAt: one.changedAt, id: one.id, note: null, open: false, person: one.person });
  }));
});

describe("hidden buyers", () => {
  it("stand on their own list, and leave it when they are shown again", () => undone(async (tx) => {
    const mine = await seller(tx);
    const [ada, ben] = [await buyer(tx, "Ada Adler"), await buyer(tx, "Ben Berg")];
    await mark(tx, mine, ada.profileId, { mark: "SAVED" });
    await mark(tx, mine, ada.profileId, { mark: "HIDDEN" });
    await mark(tx, mine, ben.profileId, { mark: "HIDDEN", note: "Wants a pool" });
    expect((await savedBuyers(mine, FIRST)).ids).toEqual([]);
    // By this the browser knows which of two notes is the later one.
    const { changedAt } = (await marksOf(mine, [ben.profileId])).get(ben.profileId)!;
    expect(await hiddenBuyers(mine, 24)).toMatchObject({ buyers: [{ changedAt, note: "Wants a pool", person: { name: "Ben B." } }, { note: null, person: { name: "Ada A." } }], ids: [ben.profileId, ada.profileId] });
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: ben.profileId } });
    expect(await hiddenBuyers(mine, 24)).toMatchObject({ buyers: [{ person: { name: "Ada A." } }], gone: [{ changedAt, note: "Wants a pool", person: { name: "Ben B." } }], ids: [ada.profileId] });
    await mark(tx, mine, ben.profileId, { mark: "NONE" });
    expect((await hiddenBuyers(mine, 24)).gone).toEqual([]);
  }));
});
