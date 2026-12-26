import { describe, expect, it } from "vitest";
import { pauseProfile, publishProfile, saveProfile } from "../buyer/change";
import { acceptDeal, endDeals, lockMyDeal } from "../deals/deals";
import { sayInterested } from "../invites/interest";
import { buyer, home, invite, seller, sessionUser, undone } from "../test/database";
import { buyerCards } from "./cards";
import { changeMarks } from "./marks";

describe("cards of chosen buyers", () => {
  it("come in the order asked for, each once, without those this seller may not see", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const [one, two, paused, blocked, hidden] = [await buyer(tx), await buyer(tx), await buyer(tx, "Paul", { status: "PAUSED" }), await buyer(tx), await buyer(tx)];
    await tx.userBlock.create({ data: { blockedUserId: sellerId, blockerUserId: blocked.userId } });
    await changeMarks((await sessionUser(tx, sellerId))!, hidden.profileId, { mark: "HIDDEN" });
    const ids = [two, paused, hidden, one, blocked, two].map(({ profileId }) => profileId);
    // Hidden ones stay reachable where they are asked for by name: their own page and the list of hidden buyers.
    expect((await buyerCards(sellerId, [...ids, "nobody"])).map(({ id }) => id)).toEqual([two.profileId, hidden.profileId, one.profileId]);
  }));

  it("tell what the seller did with them, and are new for a week or until they were opened", () => undone(async (tx) => {
    const viewer = (await sessionUser(tx, await seller(tx)))!;
    const fresh = await buyer(tx);
    const old = await buyer(tx, "Olga Old", { publishedAt: new Date(Date.now() - 8 * 86_400_000) });
    const card = async (id: string) => (await buyerCards(viewer.id, [id]))[0]!;
    expect(await card(fresh.profileId)).toMatchObject({ invited: [], isNew: true, note: null, saved: false, viewedAt: null });
    expect(await card(old.profileId)).toMatchObject({ isNew: false });
    await changeMarks(viewer, fresh.profileId, { mark: "SAVED", note: "Call on Monday.", viewed: true });
    expect(await card(fresh.profileId)).toMatchObject({ isNew: false, note: "Call on Monday.", saved: true, viewedAt: expect.any(String) });
    expect((await buyerCards(await seller(tx), [fresh.profileId]))[0]).toMatchObject({ isNew: true, note: null, saved: false, viewedAt: null });
  }));

  it("say when a buyer changed what they look for or came back after this seller opened them, and only until the next visit", () => undone(async (tx) => {
    const [viewer, other] = [(await sessionUser(tx, await seller(tx)))!, (await sessionUser(tx, await seller(tx, "Omar Other")))!];
    const { profileId, userId } = await buyer(tx);
    const card = async (sellerId = viewer.id) => (await buyerCards(sellerId, [profileId]))[0]!;
    const updated = async (sellerId?: string) => (await card(sellerId)).updatedAt;
    /** Some time passes, or both would happen in the same millisecond. */
    const later = () => new Promise((done) => setTimeout(done, 3));
    const visit = async () => { await later(); await changeMarks(viewer, profileId, { viewed: true }); await later(); };

    await saveProfile(userId, "money", { budgetMax: 1_300_000 });
    expect(await updated()).toBeNull(); // Nobody has seen anything else yet.
    await changeMarks(viewer, profileId, { mark: "SAVED" });
    expect(await updated()).toBeNull(); // Saving from the list is not opening.
    await visit();
    expect(await updated()).toBeNull();

    // Other words about oneself, another down payment and the same answers again are no news.
    await saveProfile(userId, "about", { bio: "We would love a garden." });
    await saveProfile(userId, "money", { budgetMax: 1_300_000, downPayment: 300_000 });
    expect(await updated()).toBeNull();
    await saveProfile(userId, "money", { budgetMax: 1_400_000 });
    const { criteriaChangedAt } = await tx.buyerProfile.findUniqueOrThrow({ where: { id: profileId } });
    expect(await card()).toMatchObject({ updatedAt: criteriaChangedAt.toISOString(), was: { areas: [], budgetMax: 1_300_000 } });
    expect(await updated(other.id)).toBeNull();
    await visit();
    expect(await updated()).toBeNull();

    await pauseProfile(userId);
    await publishProfile(userId);
    expect(await updated()).toEqual(expect.any(String));
    await visit();
    expect(await updated()).toBeNull();
  }));

  it("show what is going on: a chat, a buyer who is still interested, an invite nobody answered, then a no, and nothing else that ended", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const { profileId, userId } = await buyer(tx);
    const homes = [];
    for (const addressLine1 of ["1 First St", "2 Second St", "3 Third St", "4 Fourth St", "5 Fifth St", "6 Sixth St"]) homes.push(await home(tx, sellerId, { addressLine1 }));
    const invites = [];
    for (const propertyId of homes) invites.push(await invite(tx, { profileId, propertyId, sellerId }));
    await acceptDeal(tx, await lockMyDeal(tx, userId, { inviteId: invites[0]!.inviteId }));
    await endDeals(tx, { actorId: sellerId, inviteIds: [invites[2]!.inviteId], reason: "WITHDRAWN" });
    await endDeals(tx, { actorId: userId, inviteIds: [invites[3]!.inviteId], reason: "DECLINED" });
    await endDeals(tx, { actorId: null, inviteIds: [invites[4]!.inviteId, invites[5]!.inviteId], reason: "EXPIRED" });
    await sayInterested(userId, invites[4]!.inviteId);
    const [card] = await buyerCards(sellerId, [profileId]);
    expect(card!.invited.map(({ homeName, href, state }) => [homeName, href, state.kind])).toEqual([
      ["1 First St", `/messages/${invites[0]!.conversationId}`, "open"], ["5 Fifth St", `/messages/${invites[4]!.conversationId}`, "ended"],
      ["2 Second St", `/messages/${invites[1]!.conversationId}`, "waiting"], ["4 Fourth St", `/messages/${invites[3]!.conversationId}`, "ended"],
    ]);
    expect((await buyerCards(await seller(tx), [profileId]))[0]!.invited).toEqual([]);
  }));

  it("forget a no once the same home was offered again, or its address was another one", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const { profileId, userId } = await buyer(tx);
    const propertyId = await home(tx, sellerId);
    const kinds = async () => (await buyerCards(sellerId, [profileId]))[0]!.invited.map(({ state }) => state.kind);
    const offer = async (sentAt: Date) => {
      const { inviteId } = await invite(tx, { profileId, propertyId, sellerId });
      await tx.invite.update({ data: { sentAt }, where: { id: inviteId } });
      return inviteId;
    };
    const minutes = (ago: number) => new Date(Date.now() - ago * 60_000);
    await endDeals(tx, { actorId: userId, inviteIds: [await offer(minutes(3))], reason: "DECLINED" });
    expect(await kinds()).toEqual(["ended"]);
    const again = await offer(minutes(2));
    expect(await kinds()).toEqual(["waiting"]);
    await endDeals(tx, { actorId: sellerId, inviteIds: [again], reason: "WITHDRAWN" });
    expect(await kinds()).toEqual([]);
    await endDeals(tx, { actorId: userId, inviteIds: [await offer(minutes(1))], reason: "DECLINED" });
    expect(await kinds()).toEqual(["ended"]);
    await tx.sellerProperty.update({ data: { addressLine1: "9 Other St" }, where: { id: propertyId } });
    expect(await kinds()).toEqual([]);
  }));

  it("compare with one of the seller's own homes, never with somebody else's", () => undone(async (tx) => {
    const [sellerId, other] = [await seller(tx), await seller(tx)];
    const { profileId } = await buyer(tx);
    const facts = { price: 1_300_000 };
    const [mine, theirs] = [await home(tx, sellerId, facts), await home(tx, other, facts)];
    const [card] = await buyerCards(sellerId, [profileId], { homeId: mine });
    expect(card!.match!.map(({ key, result }) => [key, result])).toEqual([["area", "fits"], ["budget", "misses"], ["type", "fits"]]);
    expect((await buyerCards(sellerId, [profileId], { homeId: theirs }))[0]!.match).toBeNull();
  }));
});
