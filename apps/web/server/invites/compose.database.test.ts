import type { Opening } from "@liber/validators";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { blockPerson, endDeals } from "../deals/deals";
import { buyer, home, invite, seller, sessionUser, undone } from "../test/database";
import { newInvite, type NewInvite } from "./compose";
import { sayInterested } from "./interest";
import { sendInvite } from "./send";

/** A seller with a home that fits, one that is too expensive, and a draft; and a buyer. */
async function scene(tx: Tx) {
  const sellerId = await seller(tx);
  const dear = await home(tx, sellerId, { price: 1_900_000 });
  const fitting = await home(tx, sellerId);
  const { id: draft } = await tx.sellerProperty.create({ data: { addressLine1: "9 Draft Lane", city: "Pasadena", ownerUserId: sellerId, propertyType: "HOME", state: "CA", zip: "91104" }, select: { id: true } });
  const { profileId, userId: buyerId } = await buyer(tx, "Maya Rivera", { bio: "We love gardens.", downPayment: 250_000 });
  const look = async (id = profileId, lastUsed?: string) => newInvite((await sessionUser(tx, sellerId))!, id, lastUsed);
  return { buyerId, dear, draft, fitting, look, profileId, sellerId };
}
const order = (page: unknown) => (page as NewInvite).homes.map(({ free, home }) => [home.id, free]);

describe("writing an invite", () => {
  it("starts with the home that fits best, or with the one the seller used last", () => undone(async (tx) => {
    const { dear, draft, fitting, look, profileId } = await scene(tx);
    const page = await look();
    expect(page).toMatchObject({ buyer: { person: { name: "Maya R." } }, homeId: fitting, limit: { left: 25, nextAt: null }, seller: { name: "Nora E." } });
    expect(order(page)).toEqual([[fitting, true], [dear, true], [draft, false]]);
    const unready = (page as NewInvite).homes[2]!;
    expect(unready).toMatchObject({ before: null, ready: false, status: { kind: "NEEDS_PROOF" } });

    expect(await look(profileId, dear)).toMatchObject({ homeId: dear });
    for (const lastUsed of [draft, "nothing"]) expect(await look(profileId, lastUsed)).toMatchObject({ homeId: fitting });
  }));

  it("says what happened before, puts a home the buyer turned down last, and never offers an open one twice", () => undone(async (tx) => {
    const { buyerId, dear, draft, fitting, look, profileId, sellerId } = await scene(tx);
    const { inviteId } = await invite(tx, { profileId, propertyId: fitting, sellerId });
    await endDeals(tx, { actorId: buyerId, inviteIds: [inviteId], reason: "DECLINED" });
    const declined = await look();
    expect(declined).toMatchObject({ homeId: dear });
    expect(order(declined)).toEqual([[dear, true], [fitting, true], [draft, false]]);
    expect((declined as NewInvite).homes[1]!.before!.state).toMatchObject({ kind: "ended", reason: "DECLINED" });

    const { conversationId } = await invite(tx, { profileId, propertyId: dear, sellerId });
    const open = await look(profileId, dear);
    expect(open).toMatchObject({ homeId: fitting });
    expect((open as NewInvite).homes.find(({ home }) => home.id === dear)).toMatchObject({ before: { conversationId, state: { kind: "waiting" } }, free: false });
  }));

  it("still starts with the best fitting home after an invite nobody answered or the seller took back", () => undone(async (tx) => {
    const { dear, draft, fitting, look, profileId, sellerId } = await scene(tx);
    for (const reason of ["EXPIRED", "WITHDRAWN"] as const) {
      const { inviteId } = await invite(tx, { profileId, propertyId: fitting, sellerId });
      await endDeals(tx, { actorId: reason === "WITHDRAWN" ? sellerId : null, inviteIds: [inviteId], reason });
      const page = await look();
      expect(page).toMatchObject({ homeId: fitting, homes: [{ before: { state: { kind: "ended" } } }, {}, {}] });
      expect(order(page)).toEqual([[fitting, true], [dear, true], [draft, false]]);
    }
  }));

  it("starts with a home the buyer is still interested in, whatever fits better or was used last", () => undone(async (tx) => {
    const { buyerId, dear, fitting, look, profileId, sellerId } = await scene(tx);
    const { inviteId } = await invite(tx, { profileId, propertyId: dear, sellerId });
    await endDeals(tx, { actorId: buyerId, inviteIds: [inviteId], reason: "DECLINED" });
    expect(await look(profileId, dear)).toMatchObject({ homeId: fitting });
    await sayInterested(buyerId, inviteId);
    expect(await look(profileId, fitting)).toMatchObject({ homeId: dear });
  }));

  it("knows the words the seller wrote last about each home", () => undone(async (tx) => {
    const { dear, fitting, look, profileId, sellerId } = await scene(tx);
    const words = async () => Object.fromEntries(((await look()) as NewInvite).homes.map((choice) => [choice.home.id, choice.words]));
    expect(Object.values(await words())).toEqual([null, null, null]);

    const others = [await buyer(tx, "Omar Haddad"), await buyer(tx, "Al Stone"), await buyer(tx, "Ruth Ackerman")];
    const send = (who: number, propertyId: string, note: string | undefined, opening: Opening = "SELLER_NEXT_STEPS") =>
      sendInvite(sellerId, { buyerProfileId: others[who]!.profileId, homeId: propertyId, note, opening });
    await send(0, fitting, "The kitchen was done in 2021.");
    const { conversationId } = await send(1, fitting, "Also has a quiet yard.", "SELLER_TIMING_AND_PLANS");
    await send(2, fitting, undefined);
    await sendInvite(await seller(tx, "Somebody Else"), { buyerProfileId: profileId, homeId: dear, note: "Not my home.", opening: "SELLER_NEXT_STEPS" }).catch(() => null);
    expect(await words()).toMatchObject({ [dear]: null, [fitting]: { note: "Also has a quiet yard.", opening: "SELLER_TIMING_AND_PLANS" } });

    // Nobody reads the name of somebody else, and what LiberDoor took away stays away.
    await send(0, dear, "Omar, the garden is large.");
    expect(await words()).toMatchObject({ [dear]: null });
    await tx.message.updateMany({ data: { moderationStatus: "REDACTED" }, where: { conversationId, kind: "INVITE" } });
    expect(await words()).toMatchObject({ [fitting]: null });
  }));

  it.each([["Mary-Ann Stone", "Hi Mary-Ann, the garden is large."], ["D'Angelo Brown", "Hi D'Angelo, the garden is large."], ["Dr. Maya Ann Rivera", "Hi Maya, the garden is large."], ["José Marín", "Hi Jose, the garden is large."]])(
    "does not offer words that name %s", (name, note) => undone(async (tx) => {
      const { fitting, look, sellerId } = await scene(tx);
      await sendInvite(sellerId, { buyerProfileId: (await buyer(tx, name)).profileId, homeId: fitting, note, opening: "SELLER_NEXT_STEPS" });
      expect(((await look()) as NewInvite).homes.map(({ words }) => words)).toEqual([null, null, null]);
    }));

  it("tells the browser no more about the buyer than a search does", () => undone(async (tx) => {
    const { buyerId, look, sellerId } = await scene(tx);
    const text = JSON.stringify(await look());
    for (const secret of [buyerId, sellerId, "@test.invalid", "Rivera", "Ellison", "gardens", "250000"]) expect(text).not.toContain(secret);
  }));

  it("has nothing for a buyer who takes no invites, whatever the reason, and for a seller without approval", () => undone(async (tx) => {
    const { buyerId, look, profileId, sellerId } = await scene(tx);
    for (const nobody of ["nothing", "", "00000000-0000-4000-8000-000000000001"]) expect(await look(nobody)).toBeNull();
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    expect(await look()).toBeNull();
    await tx.buyerProfile.update({ data: { status: "ACTIVE" }, where: { id: profileId } });
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: sellerId } });
    expect(await look()).toBeNull();
    await tx.sellerAccess.update({ data: { status: "APPROVED" }, where: { userId: sellerId } });
    await blockPerson(tx, { blockedId: sellerId, blockerId: buyerId });
    expect(await look()).toBeNull();
  }));

  it("knows a buyer who paused while something is still open with them", () => undone(async (tx) => {
    const { fitting, look, profileId, sellerId } = await scene(tx);
    const { conversationId } = await invite(tx, { profileId, propertyId: fitting, sellerId });
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    expect(await look()).toEqual({ away: true, conversationId, person: expect.objectContaining({ name: "Maya R." }) });
  }));
});
