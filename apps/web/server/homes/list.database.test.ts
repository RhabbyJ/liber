import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { buyer, home, invite, person, seller, sessionUser, undone, waitingDeal, write } from "../test/database";
import { rival, sentLetter, submit } from "../loi/letters.test-helper";
import { readActivity } from "../notifications";
import { ownHomes } from "./list";
import { homePage } from "./page";

describe("a seller's homes", () => {
  it("show where they stand, who fits, and what is open", () => undone(async (tx) => {
    const { conversationId, inviteId, propertyId, sellerId } = await waitingDeal(tx);
    const user = (await sessionUser(tx, sellerId))!;
    const [ready] = await ownHomes(user);
    expect(ready).toMatchObject({ missing: ["photos"], status: { kind: "READY", test: false }, talks: { conversationIds: [], invites: 1, letters: 0, yourTurn: 0 } });
    // Counted without the buyers of the shared test data, so only that it counts at all.
    expect(ready!.buyers).toBeGreaterThanOrEqual(1);
    await tx.invite.update({ data: { acceptedAt: new Date() }, where: { id: inviteId } });
    await tx.sellerProperty.create({ data: { ownerUserId: sellerId, propertyType: "LAND" } });
    const homes = await ownHomes(user);
    expect(homes.map(({ buyers, missing, status }) => [status.kind, missing, buyers === null])).toEqual([["READY", ["photos"], false], ["NEEDS_DETAILS", ["price", "photos"], true]]);
    expect(homes[1]!.talks).toBeNull();
    // The newer one waits: buyers want this one.
    expect(homes[0]).toMatchObject({ facts: { id: propertyId }, talks: { conversationIds: [conversationId], invites: 0 } });
  }));

  it("begin with the ones that wait for the seller, and show their first photo", () => undone(async (tx) => {
    const letter = await sentLetter(tx);
    const { sellerId } = letter;
    const refused = await home(tx, sellerId, { createdAt: new Date(Date.now() - 9 * 86_400_000) });
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "REJECTED" }, where: { id: refused } });
    const [older, newer] = [await home(tx, sellerId, { createdAt: new Date(Date.now() - 5 * 86_400_000) }), await home(tx, sellerId, { createdAt: new Date(Date.now() + 60_000) })];
    const photo = (id: string, sortOrder: number, propertyIdentityVersion = 1) => ({ id, propertyId: older, propertyIdentityVersion, sortOrder, storagePath: `${older}/${id}` });
    // One was deleted a moment ago, and one shows a former address.
    await tx.propertyImage.createMany({ data: [photo("second", 2), photo("cover", 1), photo("gone", 0, 1_000_001), photo("former", 0, 7)] });
    const homes = await ownHomes((await sessionUser(tx, sellerId))!);
    expect(homes.map(({ facts }) => facts.id)).toEqual([letter.propertyId, refused, newer, older]);
    expect(homes[3]).toMatchObject({ facts: { photos: [{ id: "cover" }] }, missing: [] });
  }));

  it("say who fits them from the first day, but not to an account on hold", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    await buyer(tx);
    const { id: homeId } = await tx.sellerProperty.create({
      data: { addressLine1: "77 Sample Way", city: "Pasadena", ownerUserId: sellerId, price: 1_100_000, propertyType: "HOME", state: "CA", zip: "91104" }, select: { id: true },
    });
    for (const status of ["PENDING", "REJECTED", "SUSPENDED"] as const) {
      await tx.sellerAccess.update({ data: { reason: "Because", status }, where: { userId: sellerId } });
      const user = (await sessionUser(tx, sellerId))!;
      const [listed, page] = [(await ownHomes(user))[0]!, (await homePage(user, homeId))!];
      expect([page.access, page.status.kind]).toEqual([status, "NEEDS_PROOF"]);
      if (status === "SUSPENDED") expect([listed.buyers, page.buyers]).toEqual([null, null]);
      else expect(listed.buyers).toBeGreaterThanOrEqual(1);
    }
  }));

  it("say what became of their invites, also once nothing is open about them", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId, { addressLine1: "11 Sample Way" });
    const send = async () => {
      const { profileId } = await buyer(tx);
      return (await invite(tx, { profileId, propertyId: homeId, sellerId })).inviteId;
    };
    const set = (id: string, data: Record<string, Date>) => tx.invite.update({ data, select: { id: true }, where: { id } });
    const page = async () => (await homePage((await sessionUser(tx, sellerId))!, homeId))!;
    expect(await page()).toMatchObject({ results: { invited: 0, opened: 0, replied: 0 }, talks: null });
    // One from before the address was another one.
    await set(await send(), { viewedAt: new Date() });
    await tx.sellerProperty.update({ data: { addressLine1: "12 Sample Way" }, where: { id: homeId } });
    await tx.sellerProperty.update({
      data: { attestationVersion: "test", authorityAttestedAt: new Date(), authorityAttestedByUserId: sellerId, authorityAttestedIdentityVersion: 2, ownershipVerificationStatus: "APPROVED" }, where: { id: homeId },
    });
    const [ranOut, open] = [await send(), await send()];
    await set(open, { acceptedAt: new Date(), viewedAt: new Date() });
    await set(ranOut, { expiresAt: new Date(Date.now() - 60_000), viewedAt: new Date() });
    expect(await page()).toMatchObject({ results: { invited: 2, opened: 2, replied: 1 }, talks: { conversationIds: [expect.any(String)], invites: 0 } });
  }));

  it("are nobody else's business", () => undone(async (tx) => {
    const { buyerId, propertyId, sellerId } = await waitingDeal(tx);
    expect((await homePage((await sessionUser(tx, sellerId))!, propertyId))?.facts.id).toBe(propertyId);
    for (const id of [buyerId, await seller(tx), await person(tx, ["ADMIN", "SELLER"])]) {
      const user = (await sessionUser(tx, id))!;
      expect(await homePage(user, propertyId)).toBeNull();
      expect(await ownHomes(user)).toEqual([]);
    }
  }));

  it("count each conversation once and for its own home", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const [a, b] = [await home(tx, sellerId), await home(tx, sellerId)];
    const { profileId } = await buyer(tx);
    const other = await buyer(tx, "Owen Hart");
    const deals = [await invite(tx, { profileId, propertyId: a, sellerId }), await invite(tx, { profileId: other.profileId, propertyId: a, sellerId }), await invite(tx, { profileId, propertyId: b, sellerId })];
    await tx.invite.updateMany({ data: { acceptedAt: new Date() }, where: { id: { in: [deals[0]!.inviteId, deals[1]!.inviteId] } } });
    const talks = new Map((await ownHomes((await sessionUser(tx, sellerId))!)).map((one) => [one.facts.id, one.talks!]));
    expect([a, b].map((id) => [talks.get(id)!.conversationIds.length, talks.get(id)!.invites])).toEqual([[2, 0], [0, 1]]);
  }));

  it("say in which chats a buyer waits for the seller, and what is on hold", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const homeId = await home(tx, sellerId);
    const [maya, owen, tess] = [await buyer(tx, "Maya Rivera"), await buyer(tx, "Owen Hart"), await buyer(tx, "Tess Moran")];
    const deals = [];
    for (const { profileId } of [maya, owen, tess]) deals.push(await invite(tx, { profileId, propertyId: homeId, sellerId }));
    const [first, second] = [deals[0]!, deals[1]!];
    await tx.invite.updateMany({ data: { acceptedAt: new Date() }, where: { id: { in: [first.inviteId, second.inviteId] } } });
    const user = (await sessionUser(tx, sellerId))!;
    const now = async () => [(await homePage(user, homeId))!.talks, (await readActivity(user)).waitingBuyers] as const;
    expect(await now()).toEqual([expect.objectContaining({ asks: [], held: { chats: 0, invites: 0 }, invites: 1 }), 0]);
    await write(tx, first.conversationId, maya.userId, "Is the roof new?");
    await write(tx, second.conversationId, owen.userId, "Thank you.");
    expect(await now()).toEqual([expect.objectContaining({ asks: [{ href: `/messages/${first.conversationId}`, name: "Maya", tour: false }] }), 1]);
    await write(tx, first.conversationId, sellerId, "Two years old. Is that fine?");
    const tour = (hours: number) => tx.tour.create({
      data: { clientActionId: randomUUID(), conversationId: second.conversationId, durationMinutes: 30, proposedByUserId: owen.userId, slots: [new Date(Date.now() + hours * 3_600_000)] }, select: { id: true },
    });
    const { id } = await tour(-2);
    expect((await now())[1]).toBe(0);
    await tx.tour.delete({ where: { id } });
    await tour(24);
    expect(await now()).toEqual([expect.objectContaining({ asks: [{ href: `/messages/${second.conversationId}`, name: "Owen", tour: true }] }), 1]);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "REJECTED" }, where: { id: homeId } });
    expect(await now()).toEqual([expect.objectContaining({ asks: [], held: { chats: 2, invites: 1 } }), 0]);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "NOT_SUBMITTED" }, where: { id: homeId } });
    await home(tx, sellerId, { createdAt: new Date(Date.now() + 60_000) });
    expect((await ownHomes(user))[0]!.facts.id).toBe(homeId);
  }));

  it("show the letters that came in, and that one of them waits for an answer", () => undone(async (tx) => {
    const letter = await sentLetter(tx);
    await rival(tx, letter, "Owen Hart");
    const user = (await sessionUser(tx, letter.sellerId))!;
    expect((await ownHomes(user))[0]!.talks).toMatchObject({ letters: 2, yourTurn: 2 });
    await submit(tx, letter.sellerId, letter.letterId, { price: 115_000_000 });
    expect((await homePage(user, letter.propertyId))!.talks).toMatchObject({ letters: 2, yourTurn: 1 });
  }));
});
