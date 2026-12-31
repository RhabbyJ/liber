import { afterEach, describe, expect, it, vi } from "vitest";
import { saveProfile } from "../buyer/change";
import { count } from "../core/limit";
import type { Tx } from "../core/db";
import { blockPerson } from "../deals/deals";
import { changeMarks } from "../search/marks";
import { buyer, home, invite, person, seller, undone, waitingDeal } from "../test/database";
import { sessionUser } from "../test/people";
import { buyerPage, type BuyerPage } from "./buyer-page";
import { BUYERS_A_DAY, mayOpen } from "./opened";

afterEach(() => vi.unstubAllEnvs());

const open = async (tx: Tx, viewerId: string, id: string, from: { home?: string; lastHome?: string } = {}) =>
  buyerPage((await sessionUser(tx, viewerId))!, id, { ...from, preloads: false });

async function page(tx: Tx, viewerId: string, id: string, from?: { home?: string; lastHome?: string }): Promise<BuyerPage> {
  const shown = await open(tx, viewerId, id, from);
  if (!shown || !("buyer" in shown)) throw new Error("This page should have opened.");
  return shown;
}

describe("a buyer's page", () => {
  it("is nothing at all for whoever may not see it, as for a buyer who never existed", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const [mine, waiting] = [await seller(tx), await seller(tx, "Paul Pending")];
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: waiting } });
    expect((await page(tx, mine, profileId)).buyer.id).toBe(profileId);
    for (const id of ["never-existed", "", "../saved"]) expect(await open(tx, mine, id)).toBeNull();
    for (const viewer of [waiting, userId, await person(tx, ["BUYER"])]) expect(await open(tx, viewer, profileId)).toBeNull();
    await blockPerson(tx, { blockedId: mine, blockerId: userId });
    expect(await open(tx, mine, profileId)).toBeNull();
  }));

  it("tells a seller whom they blocked themselves, and never that the buyer did it", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const mine = await seller(tx);
    await blockPerson(tx, { blockedId: userId, blockerId: mine });
    expect(await open(tx, mine, profileId)).toEqual({ blocked: true });
    expect(await open(tx, await seller(tx, "Omar Other"), profileId)).toHaveProperty("buyer");
    // Somebody who lost the right to open buyers learns nothing about anybody.
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: mine } });
    expect(await open(tx, mine, profileId)).toBeNull();
  }));

  it("says that something changed since the seller's last visit, for as long as they have not opened it again", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const [mine, admin] = [await seller(tx), await person(tx, ["ADMIN"])];
    const viewer = (await sessionUser(tx, mine))!;
    expect((await page(tx, mine, profileId)).updatedAt).toBeNull();
    await changeMarks(viewer, profileId, { viewed: true });
    await new Promise((done) => setTimeout(done, 3));
    await saveProfile(userId, "home", { bedroomsMin: 4 });
    const { asOf, updatedAt, was } = await page(tx, mine, profileId);
    expect([updatedAt! < asOf, was]).toEqual([true, null]);
    await saveProfile(userId, "money", { budgetMax: 1_300_000 });
    const shown = await page(tx, mine, profileId);
    expect(shown.was).toEqual({ areas: [], budgetMax: 1_200_000 });
    // What the server keeps for this stays there.
    expect(Object.keys(shown.marks).sort()).toEqual(["changedAt", "hidden", "note", "saved", "viewedAt"]);
    expect(await page(tx, admin, profileId)).toMatchObject({ updatedAt: null, was: null });
    await new Promise((done) => setTimeout(done, 3));
    expect(Object.keys(await changeMarks(viewer, profileId, { viewed: true })).sort()).toEqual(["changedAt", "hidden", "note", "saved", "viewedAt"]);
    expect(await page(tx, mine, profileId)).toMatchObject({ updatedAt: null, was: null });
  }));

  it("tells a seller neither the surname nor how to reach the buyer outside of LiberDoor", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx, "Maya Rivera", { bio: "We look for a quiet street." });
    const { email } = await tx.user.findUniqueOrThrow({ select: { email: true }, where: { id: userId } });
    const told = JSON.stringify(await page(tx, await seller(tx), profileId));
    expect(told).toContain("Maya R.");
    expect(told).toContain("We look for a quiet street.");
    for (const secret of ["Rivera", userId, email]) expect(told).not.toContain(secret);
  }));

  it("starts with the home that fits best among those that can invite", () => undone(async (tx) => {
    const mine = await seller(tx);
    const { profileId } = await buyer(tx);
    const tooExpensive = await home(tx, mine, { price: 2_000_000 });
    const fitting = await home(tx, mine);
    const { id: notVerified } = await tx.sellerProperty.create({
      data: { addressLine1: "12 Draft Way", bathrooms: 2, bedrooms: 3, city: "Pasadena", ownerUserId: mine, price: 1_000_000, propertyType: "HOME", state: "CA", zip: "91104" }, select: { id: true },
    });
    const { homeId, homes } = await page(tx, mine, profileId);
    expect(homes.map(({ facts, ready }) => [facts.id, ready])).toEqual([[fitting, true], [tooExpensive, true], [notVerified, false]]);
    expect(homes[1]!.lines[0]).toMatchObject({ key: "budget", result: "misses" });
    expect(homeId).toBe(fitting);
    expect((await page(tx, mine, profileId, { lastHome: tooExpensive })).homeId).toBe(tooExpensive);
    expect((await page(tx, mine, profileId, { lastHome: notVerified })).homeId).toBe(fitting);
    expect((await page(tx, mine, profileId, { home: notVerified, lastHome: tooExpensive })).homeId).toBe(notVerified);
    // Somebody else's home in the address changes nothing.
    expect((await page(tx, mine, profileId, { home: await home(tx, await seller(tx, "Omar Other")) })).homeId).toBe(fitting);
  }));

  it("knows the latest invite for each home, and starts with the one that is open", () => undone(async (tx) => {
    const mine = await seller(tx);
    const { profileId } = await buyer(tx);
    const [first, second] = [await home(tx, mine), await home(tx, mine)];
    const send = (propertyId: string) => invite(tx, { profileId, propertyId, sellerId: mine });
    const old = await send(first);
    await tx.invite.update({ data: { endReason: "DECLINED", endedAt: new Date(), sentAt: new Date(Date.now() - 5 * 86_400_000) }, where: { id: old.inviteId } });
    // Not with the home they already said no to, even when it was the last one used.
    expect(await page(tx, mine, profileId, { lastHome: first })).toMatchObject({ deals: [{ homeId: first, state: { kind: "ended", reason: "DECLINED" } }], homeId: second });
    // They have taken it back since: this is the home to talk about.
    await tx.invite.update({ data: { stillInterestedAt: new Date() }, where: { id: old.inviteId } });
    expect((await page(tx, mine, profileId, { lastHome: second })).homeId).toBe(first);
    // No answer is not a no.
    await tx.invite.update({ data: { endReason: "EXPIRED", stillInterestedAt: null }, where: { id: old.inviteId } });
    expect((await page(tx, mine, profileId, { lastHome: first })).homeId).toBe(first);

    const { conversationId } = await send(first);
    const { deals, homeId } = await page(tx, mine, profileId, { lastHome: second });
    expect([deals.length, homeId]).toEqual([1, first]);
    expect(deals[0]).toMatchObject({ conversationId, homeId: first, state: { kind: "waiting" } });
    // Another seller reads nothing about it.
    expect((await page(tx, await seller(tx, "Omar Other"), profileId)).deals).toEqual([]);
  }));

  it("stays open for the seller in a conversation when the buyer pauses, and says so", () => undone(async (tx) => {
    const { profileId, sellerId } = await waitingDeal(tx);
    expect((await page(tx, sellerId, profileId)).listed).toBe(true);
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    expect((await page(tx, sellerId, profileId)).listed).toBe(false);
    expect(await open(tx, await seller(tx, "Omar Other"), profileId)).toBeNull();
  }));

  it("says that the first invite needs an ID check, and what it costs", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    const mine = await seller(tx);
    expect((await page(tx, mine, profileId)).idCheck).toBeNull(); // nobody could take the money
    vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
    expect((await page(tx, mine, profileId)).idCheck).toEqual({ isPaid: false, price: "$19" });
    expect((await page(tx, await person(tx, ["ADMIN"]), profileId)).idCheck).toBeNull();
    const now = new Date();
    const { id } = await tx.identityCheck.create({ data: { amountCents: 1_900, isLive: false, paidAt: now, status: "PAID", userId: mine } });
    expect((await page(tx, mine, profileId)).idCheck).toEqual({ isPaid: true, price: null });
    await tx.identityCheck.update({ data: { expiresAt: new Date(now.getTime() + 86_400_000), nameOnId: "Nora Ellison", status: "VERIFIED", verifiedAt: now }, where: { id } });
    expect((await page(tx, mine, profileId)).idCheck).toBeNull();
  }));

  it("offers an admin who doesn't sell no homes and no invite", () => undone(async (tx) => {
    const { profileId } = await buyer(tx);
    expect(await page(tx, await person(tx, ["ADMIN"]), profileId)).toMatchObject({ deals: [], homeId: null, homes: [], idCheck: null, noneLeft: null, selling: false });
  }));
});

/** As many other buyers as this, all of them shown to the seller at that time. */
async function shown(tx: Tx, sellerId: string, many: number, at: Date) {
  const people = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO auth.users (id, email, aud, role)
    SELECT gen_random_uuid(), gen_random_uuid() || '@test.invalid', 'authenticated', 'authenticated' FROM generate_series(1, ${many}::integer) RETURNING id::text`;
  const ids = people.map(({ id }) => id);
  await tx.buyerProfile.createMany({ data: ids.map((userId) => ({ id: `many-${userId}`, userId })) });
  await tx.sellerBuyerMark.createMany({ data: ids.map((id) => ({ buyerProfileId: `many-${id}`, lastViewedAt: at, sellerId })) });
}

describe("how many buyers somebody may open", () => {
  const HOUR = 3_600_000;

  it("ends at the limit for 24 hours, while those of today stay open", () => undone(async (tx) => {
    const mine = await seller(tx);
    const [today, next] = [await buyer(tx), await buyer(tx, "Ada Adler")];
    await changeMarks((await sessionUser(tx, mine))!, today.profileId, { viewed: true });
    await shown(tx, mine, 1, new Date(Date.now() - 25 * HOUR));
    await shown(tx, mine, BUYERS_A_DAY - 2, new Date(Date.now() - 2 * HOUR));
    expect(await open(tx, mine, next.profileId)).toHaveProperty("buyer");

    await shown(tx, mine, 1, new Date(Date.now() - 23 * HOUR));
    const refused = await open(tx, mine, next.profileId) as { until: string };
    expect(Object.keys(refused)).toEqual(["until"]);
    // The oldest of them is 23 hours old, so there is room again in one.
    expect(Math.round((Date.parse(refused.until) - Date.now()) / 60_000)).toBe(60);
    expect(await open(tx, mine, today.profileId)).toHaveProperty("buyer");

    await open(tx, mine, next.profileId);
    expect(await tx.adminAuditLog.count({ where: { action: "buyers.day_limit_reached", actorUserId: mine } })).toBe(1);
    // Everybody has a limit of their own.
    expect(await open(tx, await seller(tx, "Omar Other"), next.profileId)).toHaveProperty("buyer");
  }));

  it("can't be passed by saying that somebody was opened", () => undone(async (tx) => {
    const mine = await seller(tx);
    const viewer = (await sessionUser(tx, mine))!;
    const next = await buyer(tx, "Ada Adler");
    await shown(tx, mine, BUYERS_A_DAY, new Date(Date.now() - 2 * HOUR));
    expect(await changeMarks(viewer, next.profileId, { viewed: true })).toMatchObject({ viewedAt: null });
    // Whoever saves somebody from the list still can, and no visit goes along with it.
    expect(await changeMarks(viewer, next.profileId, { mark: "SAVED", viewed: true })).toMatchObject({ saved: true, viewedAt: null });
    expect(await open(tx, mine, next.profileId)).toHaveProperty("until");
    // Admins see everybody at their desk anyway, also when they sell.
    await tx.user.update({ data: { roles: ["ADMIN", "SELLER"] }, where: { id: mine } });
    expect(await open(tx, mine, next.profileId)).toHaveProperty("buyer");
    expect(await changeMarks((await sessionUser(tx, mine))!, next.profileId, { viewed: true })).toMatchObject({ viewedAt: expect.any(String) });
  }));

  it("can't be passed by opening many at the same moment", () => undone(async (tx) => {
    const mine = await seller(tx);
    // None of them is written down before the last one is asked for.
    const asked = await Promise.all(Array.from({ length: BUYERS_A_DAY + 5 }, (_, index) => mayOpen(mine, `buyer-${index}`)));
    expect(asked.filter(Boolean)).toHaveLength(BUYERS_A_DAY);
    // Somebody who was opened today opens again, and that is no other buyer.
    const { profileId } = await buyer(tx);
    await tx.sellerBuyerMark.create({ data: { buyerProfileId: profileId, lastViewedAt: new Date(), sellerId: mine } });
    expect(await mayOpen(mine, profileId)).toBe(true);
  }));

  it("counts pages as well that were fetched without being shown", () => undone(async (tx) => {
    const mine = await seller(tx);
    const [today, next] = [await buyer(tx), await buyer(tx, "Ada Adler")];
    await changeMarks((await sessionUser(tx, mine))!, today.profileId, { viewed: true });
    for (let page = 0; page < BUYERS_A_DAY; page += 1) await count({ max: BUYERS_A_DAY, name: "buyer-page", per: 86_400 }, mine);
    expect(await open(tx, mine, next.profileId)).toHaveProperty("until");
    expect(await open(tx, mine, today.profileId)).toHaveProperty("buyer");
  }));
});
