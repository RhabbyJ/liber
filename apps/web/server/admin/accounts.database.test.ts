import { prisma } from "@liber/db";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { audit } from "../audit";
import { saveProfile } from "../buyer/change";
import { acceptDeal, dealState, findDeals, findMyDeal, lockMyDeal } from "../deals/deals";
import { buyer, home, invite, person, refusal, seller, undone, waitingDeal } from "../test/database";
import {
  addAdmin, approveSeller, askAgain, closeAccount, hideProfile, keepOnlyMe, personState, profileState, rejectSeller, removeAdmin, renamePerson, restorePerson, sellerState, showProfile,
  suspendPerson, suspendSeller,
} from "./accounts";
import { admin, beenHere, logged, minutesAgo, nobodyElse, testingOn, told } from "./fixtures.test-helper";
import { leftFromTesting } from "./test-admins";

afterEach(() => vi.unstubAllEnvs());

const REASON = { reason: "MESSAGES" };
const WORDS = "Messages that go against our rules.";
const account = (tx: Tx, id: string) => tx.user.findUniqueOrThrow({ where: { id } });
/** What a page of this person says now, for lifting the suspension that stands on it. */
const page = async (tx: Tx, userId: string) => ({ seen: personState(await account(tx, userId)), userId });
const access = (tx: Tx, userId: string) => tx.sellerAccess.findUniqueOrThrow({ where: { userId } });
const seller_ = async (tx: Tx, userId: string) => sellerState(await tx.sellerAccess.findUnique({ where: { userId } }));
const asking = async (tx: Tx) => {
  const id = await person(tx, ["SELLER"], "Pending Seller");
  await tx.sellerAccess.upsert({ create: { status: "PENDING", userId: id }, update: { status: "PENDING" }, where: { userId: id } });
  return id;
};

describe("suspending a person", () => {
  it("signs them out, ends what they had begun and tells the others only that it ended", () => undone(async (tx) => {
    const avery = await admin(tx);
    const open = await waitingDeal(tx);
    await acceptDeal(tx, await lockMyDeal(tx, open.buyerId, open));
    const other = await buyer(tx, "Ben Okafor");
    const waiting = await invite(tx, { profileId: other.profileId, propertyId: open.propertyId, sellerId: open.sellerId });
    await tx.$executeRaw`INSERT INTO auth.sessions (id, user_id) VALUES (${randomUUID()}::uuid, ${open.sellerId}::uuid)`;

    expect(await suspendPerson(avery, { ...REASON, userId: open.sellerId })).toEqual({ ended: { chats: 1, invites: 1 }, name: "Nora Ellison" });
    expect(await account(tx, open.sellerId)).toMatchObject({ status: "SUSPENDED", suspendedByUserId: avery, suspendedReason: WORDS });
    expect(await tx.$queryRaw`SELECT 1 FROM auth.sessions WHERE user_id = ${open.sellerId}::uuid`).toEqual([]);
    expect(await findDeals(tx, [open.inviteId, waiting.inviteId])).toMatchObject([{ endReason: "ADMIN", phase: "ENDED" }, { endReason: "ADMIN", phase: "ENDED" }]);
    for (const id of [open.buyerId, other.userId]) {
      expect((await told(tx, id)).at(-1)).toMatchObject({ title: expect.stringMatching(/^The chat about .+ has ended$/) });
      expect(JSON.stringify(await told(tx, id))).not.toMatch(/suspended|rules|Avery/);
    }
    expect(await tx.authOperation.findMany({ where: { userId: open.sellerId } })).toMatchObject([{ status: "PENDING", type: "BAN_USER" }]);
    expect(await tx.emailOutbox.findMany({ select: { kind: true }, where: { kind: "ACCOUNT_SUSPENDED", userId: open.sellerId } })).toHaveLength(1);
    expect(await logged(tx, open.sellerId)).toMatchObject([{ action: "person.suspended", actorUserId: avery, metadata: { chats: 1, invites: 1, reason: WORDS } }]);
  }));

  it("ends a buyer's deals too", () => undone(async (tx) => {
    const avery = await admin(tx);
    const { buyerId, inviteId } = await waitingDeal(tx);
    expect(await suspendPerson(avery, { ...REASON, userId: buyerId })).toEqual({ ended: { chats: 0, invites: 1 }, name: "Maya Rivera" });
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ phase: "ENDED" }]);
  }));

  it("works once, says who did it, and can be lifted", () => undone(async (tx) => {
    const [avery, alex, id] = [await admin(tx), await admin(tx, "Alex Kim"), await person(tx, ["BUYER"])];
    await suspendPerson(avery, { ...REASON, userId: id });
    expect(await refusal(tx, () => suspendPerson(alex, { ...REASON, userId: id }))).toMatchObject({ code: "CONFLICT", message: "Avery already suspended this account." });
    const seen = await page(tx, id);
    await restorePerson(alex, seen);
    expect(await account(tx, id)).toMatchObject({ status: "ACTIVE", suspendedAt: null, suspendedByUserId: null, suspendedReason: null });
    // Pressed again, by whoever: it is so already, and nothing happens a second time.
    expect(await restorePerson(avery, seen)).toEqual({ name: "Test Person" });
    expect(await tx.authOperation.findMany({ orderBy: { type: "asc" }, select: { status: true, type: true }, where: { userId: id } })).toEqual([
      { status: "COMPLETED", type: "BAN_USER" }, { status: "PENDING", type: "UNBAN_USER" },
    ]);
    expect(await told(tx, id)).toMatchObject([{ title: "Your account is active again" }]);
  }));

  it("says what does not come back: what they had begun, and a plan that was stopped meanwhile", () => undone(async (tx) => {
    const [avery, userId] = [await admin(tx), await seller(tx)];
    const id = "sub_restored";
    await tx.sellerSubscription.create({
      data: { createdAt: new Date(), customerId: "cus", id, isLive: false, plan: "PLUS", readAt: new Date(Date.now() - 60_000), renews: true, status: "ACTIVE", until: new Date(Date.now() + 86_400_000), userId },
    });
    const hears = async () => {
      await suspendPerson(avery, { ...REASON, userId });
      return async () => {
        await restorePerson(avery, await page(tx, userId));
        return (await told(tx, userId)).at(-1)!.body;
      };
    };
    // Lifted before the job for plans has come to it: the plan goes on.
    expect(await (await hears())()).toBe("The invites and chats you had have ended, and new ones can begin.");
    const lift = await hears();
    await tx.sellerSubscription.update({ data: { readAt: new Date(Date.now() + 1_000), renews: false }, where: { id } });
    expect(await lift()).toBe("The invites and chats you had have ended, and new ones can begin. Your plan was canceled.");
  }));

  it("is not lifted by a page from before somebody suspended them once more", () => undone(async (tx) => {
    const [avery, alex, id] = [await admin(tx), await admin(tx, "Alex Kim"), await person(tx, ["BUYER"])];
    await suspendPerson(avery, { ...REASON, userId: id });
    await tx.user.update({ data: { suspendedAt: minutesAgo(5) }, where: { id } });
    const old = await page(tx, id);
    await restorePerson(avery, old);
    await suspendPerson(avery, { reason: "FALSE_INFORMATION", userId: id });
    expect(await refusal(tx, () => restorePerson(alex, old))).toMatchObject({ code: "CONFLICT", message: "Avery already suspended this account again." });
    expect(await account(tx, id)).toMatchObject({ status: "SUSPENDED", suspendedReason: "Information that turned out to be wrong." });
  }));

  it("is never possible for oneself, and always leaves an admin", () => undone(async (tx) => {
    const [avery, alex] = [await admin(tx), await admin(tx, "Alex Kim")];
    expect(await refusal(tx, () => suspendPerson(avery, { ...REASON, userId: avery }))).toMatchObject({ message: "You can't suspend your own account." });
    await suspendPerson(avery, { ...REASON, userId: alex });
    // Alex pressed the same button for Avery at the same moment and comes second.
    expect(await refusal(tx, () => suspendPerson(alex, { ...REASON, userId: avery }))).toMatchObject({ code: "NOT_FOUND" });
    expect(await account(tx, avery)).toMatchObject({ status: "ACTIVE" });
  }));
});

describe("closing one's own account", () => {
  it("ends everything like a suspension, tells the person, and can be undone by an admin", () => undone(async (tx) => {
    const avery = await admin(tx);
    const { buyerId, inviteId, sellerId } = await waitingDeal(tx);
    for (let times = 0; times < 2; times += 1) await closeAccount(buyerId);
    expect(await account(tx, buyerId)).toMatchObject({ status: "SUSPENDED", suspendedByUserId: buyerId, suspendedReason: "You closed this account." });
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ phase: "ENDED" }]);
    // The other one reads who has left, so that nobody waits for them.
    expect(dealState((await findMyDeal(tx, sellerId, { inviteId }))!)).toMatchObject({ kind: "ended", reason: "LEFT" });
    expect(await logged(tx, buyerId)).toMatchObject([{ action: "person.closed", actorUserId: buyerId }]);
    expect(await tx.emailOutbox.findMany({ select: { kind: true }, where: { userId: buyerId } })).toContainEqual({ kind: "ACCOUNT_CLOSED" });
    expect(await tx.authOperation.findMany({ select: { type: true }, where: { userId: buyerId } })).toEqual([{ type: "BAN_USER" }]);
    await restorePerson(avery, await page(tx, buyerId));
    expect(await account(tx, buyerId)).toMatchObject({ status: "ACTIVE" });
  }));

  it("does not keep an admin from suspending them", () => undone(async (tx) => {
    const [avery, id] = [await admin(tx), await person(tx, ["BUYER"], "Maya Rivera")];
    await closeAccount(id);
    for (let times = 0; times < 2; times += 1) await suspendPerson(avery, { ...REASON, userId: id });
    expect(await account(tx, id)).toMatchObject({ status: "SUSPENDED", suspendedByUserId: avery, suspendedReason: WORDS });
    expect((await logged(tx, id)).map(({ action }) => action).sort()).toEqual(["person.closed", "person.suspended"]);
  }));

  it("is not for an admin", () => undone(async (tx) => {
    const avery = await admin(tx);
    expect(await refusal(tx, () => closeAccount(avery))).toMatchObject({ code: "CONFLICT", message: "You're an admin. Ask another admin to take that role first." });
  }));
});

describe("a name an admin corrects", () => {
  it("is told to the person and found in the history, with the one before", () => undone(async (tx) => {
    const [avery, id] = [await admin(tx), await person(tx, ["BUYER"], "Maya Rivera")];
    for (let times = 0; times < 2; times += 1) expect(await renamePerson(avery, { name: "Maya Rivera Soto", seen: "Maya Rivera", userId: id })).toEqual({ name: "Maya Rivera Soto" });
    expect(await account(tx, id)).toMatchObject({ name: "Maya Rivera Soto" });
    expect(await told(tx, id)).toMatchObject([{ body: "Papers you send us have to show this name.", title: "We changed your name to Maya Rivera Soto" }]);
    expect(await logged(tx, id)).toMatchObject([{ action: "person.renamed", actorUserId: avery, metadata: { from: "Maya Rivera", to: "Maya Rivera Soto" } }]);
    // Back again is another change, and is told as well.
    await renamePerson(avery, { name: "Maya Rivera", seen: "Maya Rivera Soto", userId: id });
    expect((await told(tx, id)).map(({ title }) => title)).toEqual(["We changed your name to Maya Rivera"]);
  }));

  it("is not written over one that came in the meantime", () => undone(async (tx) => {
    const [avery, alex, id] = [await admin(tx), await admin(tx, "Alex Kim"), await person(tx, ["BUYER"], "Maya Rivera")];
    await renamePerson(alex, { name: "Maya Soto", seen: "Maya Rivera", userId: id });
    expect(await refusal(tx, () => renamePerson(avery, { name: "Mia Rivera", seen: "Maya Rivera", userId: id }))).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("changed after you opened it") });
    expect(await account(tx, id)).toMatchObject({ name: "Maya Soto" });
  }));

  it("can be somebody's first one", () => undone(async (tx) => {
    const [avery, id] = [await admin(tx), await person(tx, [])];
    await tx.user.update({ data: { name: null }, where: { id } });
    await renamePerson(avery, { name: "Maya Rivera", seen: "", userId: id });
    expect(await account(tx, id)).toMatchObject({ name: "Maya Rivera" });
    expect(await logged(tx, id)).toMatchObject([{ metadata: { from: `${id}@test.invalid`, to: "Maya Rivera" } }]);
  }));
});

describe("what is an admin's own", () => {
  it("is decided by another one as long as there is one", () => undone(async (tx) => {
    await nobodyElse(tx);
    const avery = await admin(tx, "Avery Quinn");
    await tx.user.update({ data: { roles: ["BUYER", "SELLER", "ADMIN"] }, where: { id: avery } });
    await tx.sellerAccess.upsert({ create: { status: "PENDING", userId: avery }, update: { status: "PENDING" }, where: { userId: avery } });
    const { id: buyerProfileId } = await tx.buyerProfile.create({ data: { hiddenAt: minutesAgo(9), hiddenReason: "x", userId: avery } });
    const alex = await admin(tx, "Alex Kim");
    const own = async () => [
      () => renamePerson(avery, { name: "Avery Stone", seen: "Avery Quinn", userId: avery }),
      async () => approveSeller(avery, { seen: await seller_(tx, avery), userId: avery }),
      async () => showProfile(avery, { buyerProfileId, seen: profileState(await tx.buyerProfile.findUniqueOrThrow({ where: { id: buyerProfileId } })) }),
    ];
    for (const decide of await own()) expect(await refusal(tx, decide)).toMatchObject({ code: "CONFLICT", message: "This is your own. Another admin decides it." });
    expect([await told(tx, avery), await logged(tx, avery), await logged(tx, buyerProfileId)]).toEqual([[], [], []]);

    // Nobody else is there to do it.
    await suspendPerson(avery, { ...REASON, userId: alex });
    for (const decide of await own()) await decide();
    expect(await account(tx, avery)).toMatchObject({ name: "Avery Stone" });
    expect(await access(tx, avery)).toMatchObject({ reviewedByUserId: avery, status: "APPROVED" });
    expect(await tx.buyerProfile.findUniqueOrThrow({ where: { id: buyerProfileId } })).toMatchObject({ hiddenAt: null });
  }));
});

describe("the admin role", () => {
  it("is given and taken away, but never from oneself", () => undone(async (tx) => {
    const [avery, id] = [await admin(tx), await person(tx, ["BUYER"])];
    await beenHere(tx, id);
    expect(await addAdmin(avery, id)).toEqual({ kept: false, name: "Test Person" });
    expect((await account(tx, id)).roles).toEqual(["BUYER", "ADMIN"]);
    expect(await addAdmin(avery, id)).toEqual({ kept: true, name: "Test Person" });
    expect(await told(tx, id)).toMatchObject([{ href: "/admin", title: "You're an admin now" }]);
    expect(await refusal(tx, () => removeAdmin(avery, avery))).toMatchObject({ message: "You can't take away your own admin role. Ask another admin." });
    for (let times = 0; times < 2; times += 1) await removeAdmin(id, avery);
    expect((await account(tx, avery)).roles).toEqual([]);
    expect(await refusal(tx, () => removeAdmin(avery, id))).toMatchObject({ code: "NOT_FOUND" });
    expect((await logged(tx, id)).map(({ action }) => action)).toEqual(["admin.added"]);
    expect((await logged(tx, avery)).map(({ action }) => action)).toEqual(["admin.removed"]);
  }));

  it("waits until somebody has been inside, because until then nobody knows whose account it is", () => undone(async (tx) => {
    const [avery, id] = [await admin(tx), await person(tx, ["BUYER"])];
    expect(await refusal(tx, () => addAdmin(avery, id))).toMatchObject({ code: "CONFLICT", message: expect.stringMatching(/^Test Person hasn't logged in yet/) });
    expect([(await account(tx, id)).roles, await told(tx, id), await logged(tx, id)]).toEqual([["BUYER"], [], []]);
  }));

  it("is not for a suspended account", () => undone(async (tx) => {
    const [avery, id] = [await admin(tx), await person(tx, ["BUYER"])];
    await suspendPerson(avery, { ...REASON, userId: id });
    expect(await refusal(tx, () => addAdmin(avery, id))).toMatchObject({ message: "This account is suspended. Restore it first." });
  }));

  it("cannot be taken away in testing mode, where everybody has it", () => undone(async (tx) => {
    const [avery, alex] = [await admin(tx), await admin(tx, "Alex Kim")];
    testingOn();
    expect(await refusal(tx, () => removeAdmin(avery, alex))).toMatchObject({ message: "While LiberDoor is in testing mode, everybody is an admin." });
  }));
});

describe("the admins that testing mode made", () => {
  type Given = "admin_role_preview_self_grant" | "testing_mode.access_granted";
  /** The role as testing mode gives it, an hour ago. */
  const given = async (tx: Tx, id: string, { ago = 60, ...details }: { admin?: boolean; ago?: number } = {}, action: Given = "testing_mode.access_granted") => {
    await audit(tx, { action, actorId: id, details, target: { id, type: "user" } });
    await tx.adminAuditLog.updateMany({ data: { createdAt: minutesAgo(ago) }, where: { action, targetId: id } });
    return id;
  };
  const rolesOf = async (tx: Tx, ids: string[]) => Promise.all(ids.map(async (id) => (await account(tx, id)).roles));
  const names = async (adminId: string) => {
    const left = await leftFromTesting(adminId);
    return left && { ...left, leaving: left.leaving.map(({ name }) => name).sort(), staying: left.staying.sort() };
  };

  it("lose the role in one press, except for whoever presses and whom somebody has chosen", () => undone(async (tx) => {
    await nobodyElse(tx);
    const [avery, robin, casey, alex, jo] = [await admin(tx, "Avery Test"), await person(tx, ["BUYER", "ADMIN"], "Robin Test"), await admin(tx, "Casey Test"), await admin(tx, "Alex Test"), await admin(tx, "Jo Test")];
    for (const id of [avery, robin, alex]) await given(tx, id);
    await given(tx, casey, {}, "admin_role_preview_self_grant");
    expect(await names(avery)).toEqual({ leaving: ["Alex Test", "Casey Test", "Robin Test"], me: true, staying: ["Jo Test"] });

    // Making an admin of somebody who is one from testing mode is the decision that they stay.
    for (let times = 0; times < 2; times += 1) expect(await addAdmin(avery, alex)).toEqual({ kept: true, name: "Alex Test" });
    expect(await told(tx, alex)).toEqual([]); // Alex has been one all the time
    expect(await logged(tx, alex)).toMatchObject([{ action: "testing_mode.access_granted" }, { action: "admin.kept", actorUserId: avery }]);
    expect(await names(jo)).toEqual({ leaving: ["Avery Test", "Casey Test", "Robin Test"], me: false, staying: ["Alex Test"] });

    expect(await keepOnlyMe(avery)).toEqual({ removed: 2 });
    expect(await rolesOf(tx, [avery, robin, casey, alex, jo])).toEqual([["ADMIN"], ["BUYER"], [], ["ADMIN"], ["ADMIN"]]);
    for (const id of [robin, casey]) expect((await logged(tx, id)).at(-1)).toMatchObject({ action: "admin.removed", actorUserId: avery });
    expect((await logged(tx, avery)).at(-1)).toMatchObject({ action: "admin.kept", actorUserId: avery });
    expect(await tx.$queryRaw`SELECT 1 FROM auth.sessions WHERE user_id = ${robin}::uuid`).toEqual([]);

    // Pressed once more, also by another one: nothing is left to do.
    for (const id of [avery, jo]) expect([await keepOnlyMe(id), await names(id)]).toEqual([{ removed: 0 }, null]);
    expect(await logged(tx, avery)).toHaveLength(2);
  }));

  it("never leave LiberDoor without one: the last one stays, and the second of two who press at once is not one any more", () => undone(async (tx) => {
    await nobodyElse(tx);
    const [avery, robin] = [await given(tx, await admin(tx, "Avery Test")), await given(tx, await admin(tx, "Robin Test"))];
    expect(await keepOnlyMe(avery)).toEqual({ removed: 1 });
    expect(await refusal(tx, () => keepOnlyMe(robin))).toMatchObject({ code: "NOT_FOUND" });
    const last = await given(tx, await admin(tx, "Last Test"));
    expect(await names(last)).toMatchObject({ leaving: [], me: true });
    expect(await keepOnlyMe(last)).toEqual({ removed: 0 });
    expect([await rolesOf(tx, [avery, last]), await names(last)]).toEqual([[["ADMIN"], ["ADMIN"]], null]);
  }));

  it("are no question while testing mode is on", () => undone(async (tx) => {
    const [avery, robin] = [await given(tx, await admin(tx, "Avery Test")), await given(tx, await admin(tx, "Robin Test"))];
    testingOn();
    expect(await names(avery)).toBeNull();
    expect(await refusal(tx, () => keepOnlyMe(avery))).toMatchObject({ message: "While LiberDoor is in testing mode, everybody is an admin." });
    expect(await rolesOf(tx, [avery, robin])).toEqual([["ADMIN"], ["ADMIN"]]);
  }));

  it("are those whose role came with it: the newest entry about the role counts, and one about seller access is none", () => undone(async (tx) => {
    await nobodyElse(tx);
    const [avery, alex] = [await admin(tx, "Avery Test"), await person(tx, ["SELLER"], "Alex Test")];
    await beenHere(tx, alex);
    await addAdmin(avery, alex);
    await given(tx, alex, { admin: false, ago: -1 });
    expect(await names(avery)).toBeNull();
    // Taken away, and given again by the next testing mode.
    await removeAdmin(avery, alex);
    await tx.user.update({ data: { roles: ["SELLER", "ADMIN"] }, where: { id: alex } });
    await given(tx, alex, { admin: true, ago: -2 });
    expect(await names(avery)).toMatchObject({ leaving: ["Alex Test"], me: false });
  }));
});

describe("a seller's access", () => {
  it("is approved once and the seller is told", () => undone(async (tx) => {
    const [avery, alex, id] = [await admin(tx), await admin(tx, "Alex Kim"), await asking(tx)];
    const seen = await seller_(tx, id);
    expect(await approveSeller(avery, { seen, userId: id })).toEqual({ name: "Pending Seller", restored: false });
    expect(await access(tx, id)).toMatchObject({ reason: null, reviewedByUserId: avery, status: "APPROVED" });
    expect(await refusal(tx, () => rejectSeller(alex, { reason: "NO_HOME", seen, userId: id }))).toMatchObject({ code: "CONFLICT", message: "Avery already approved this seller." });
    expect(await told(tx, id)).toMatchObject([{ title: "Your seller account is approved" }]);
    expect(await logged(tx, id)).toHaveLength(1);
  }));

  it("is rejected with a reason, and the seller can ask again", () => undone(async (tx) => {
    const [avery, id] = [await admin(tx), await asking(tx)];
    await rejectSeller(avery, { reason: "NO_HOME", seen: await seller_(tx, id), userId: id });
    const words = "Add the home you want to sell first, then ask again.";
    expect(await access(tx, id)).toMatchObject({ reason: words, status: "REJECTED" });
    expect(await told(tx, id)).toMatchObject([{ body: words, title: "Your seller account wasn't approved" }]);
    for (let times = 0; times < 2; times += 1) expect(await askAgain(id)).toBe(true);
    // The admin who decides next still sees what was wrong the last time.
    expect(await access(tx, id)).toMatchObject({ reason: words, reviewedByUserId: avery, status: "PENDING" });
    await approveSeller(avery, { seen: await seller_(tx, id), userId: id });
    expect(await askAgain(id)).toBe(false);
    expect(await access(tx, id)).toMatchObject({ reason: null, status: "APPROVED" });
    expect((await logged(tx, id)).map(({ action }) => action)).toEqual(["seller.rejected", "seller.asked_again", "seller.approved"]);
  }));

  it("puts everything on hold when it is suspended, and only an admin can bring it back", () => undone(async (tx) => {
    const avery = await admin(tx);
    const { inviteId, sellerId } = await waitingDeal(tx);
    const [alex, before] = [await admin(tx, "Alex Kim"), await seller_(tx, sellerId)];
    await suspendSeller(avery, { reason: "OUTSIDE_PAYMENT", seen: before, userId: sellerId });
    // Not "suspended": that is another, much harder step.
    expect(await refusal(tx, () => suspendSeller(alex, { reason: "OUTSIDE_PAYMENT", seen: before, userId: sellerId }))).toMatchObject({ message: "Avery already put this seller on hold." });
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ hold: "SELLER", phase: "WAITING" }]);
    expect(await askAgain(sellerId)).toBe(false);
    expect(await approveSeller(avery, { seen: await seller_(tx, sellerId), userId: sellerId })).toMatchObject({ restored: true });
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ hold: null }]);
    expect((await told(tx, sellerId)).map(({ type }) => type)).toEqual(["SELLER_APPROVED"]);
    expect((await logged(tx, sellerId)).map(({ action }) => action)).toEqual(["seller.suspended", "seller.restored"]);
  }));

  it("goes back to the desk when it was given by mistake, and the seller reads why", () => undone(async (tx) => {
    const avery = await admin(tx);
    const { inviteId, sellerId } = await waitingDeal(tx);
    const before = await seller_(tx, sellerId);
    const takeBack = () => suspendSeller(avery, { reason: "MISTAKE", seen: before, userId: sellerId });
    expect(await takeBack()).toMatchObject({ again: true });
    expect(await access(tx, sellerId)).toMatchObject({ reason: "It was approved by mistake. We're looking at it again.", status: "PENDING" });
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ hold: "SELLER", phase: "WAITING" }]);
    expect(await told(tx, sellerId)).toMatchObject([{ body: "It was approved by mistake. We're looking at it again.", title: "Your seller account is on hold" }]);
    // Pressed twice.
    expect(await takeBack()).toMatchObject({ again: true });
    await approveSeller(avery, { seen: await seller_(tx, sellerId), userId: sellerId });
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ hold: null }]);
    expect((await logged(tx, sellerId)).map(({ action }) => action)).toEqual(["seller.reopened", "seller.approved"]);
  }));

  it("exists for a seller whose request was never written down", () => undone(async (tx) => {
    const [avery, id] = [await admin(tx), await person(tx, ["SELLER"])];
    await tx.sellerAccess.deleteMany({ where: { userId: id } });
    await approveSeller(avery, { seen: await seller_(tx, id), userId: id });
    expect(await access(tx, id)).toMatchObject({ status: "APPROVED" });
  }));

  it("is not for people who don't sell, and not for suspended accounts", () => undone(async (tx) => {
    const [avery, maya, nora] = [await admin(tx), await person(tx, ["BUYER"]), await seller(tx)];
    expect(await refusal(tx, () => approveSeller(avery, { seen: "NONE", userId: maya }))).toMatchObject({ message: "This person isn't a seller." });
    await suspendPerson(avery, { ...REASON, userId: nora });
    expect(await refusal(tx, async () => suspendSeller(avery, { ...REASON, seen: await seller_(tx, nora), userId: nora }))).toMatchObject({ message: "This account is suspended. Restore it first." });
  }));
});

describe("a buyer profile", () => {
  const state = async (tx: Tx, id: string) => profileState(await tx.buyerProfile.findUniqueOrThrow({ where: { id } }));
  const listed = async (tx: Tx, id: string) => (await tx.$queryRaw<unknown[]>`SELECT 1 FROM app_private.listed_buyers WHERE profile_id = ${id}`).length > 0;

  it("is hidden with a reason, holds its deals, and comes back", () => undone(async (tx) => {
    const avery = await admin(tx);
    const { buyerId, inviteId, profileId } = await waitingDeal(tx);
    await hideProfile(avery, { buyerProfileId: profileId, reason: "CONTACT_DETAILS", seen: await state(tx, profileId) });
    expect(await listed(tx, profileId)).toBe(false);
    expect(await findDeals(tx, [inviteId])).toMatchObject([{ hold: "BUYER", phase: "WAITING" }]);
    expect(await told(tx, buyerId)).toMatchObject([{ body: "Your text has contact details in it. Take them out.", title: "Your buyer profile is hidden" }]);
    await showProfile(avery, { buyerProfileId: profileId, seen: await state(tx, profileId) });
    expect(await listed(tx, profileId)).toBe(true);
    expect(await tx.buyerProfile.findUniqueOrThrow({ where: { id: profileId } })).toMatchObject({ hiddenAs: null, hiddenAt: null, hiddenByUserId: null, hiddenReason: null });
    expect(await told(tx, buyerId)).toMatchObject([{ body: "Sellers can find you again.", title: "Your buyer profile is no longer hidden" }]);
  }));

  it("stays hidden with a new reason after the buyer changed it, and both are told", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    await tx.buyerProfile.update({ data: { hiddenAt: minutesAgo(60), hiddenByUserId: avery, hiddenReason: "x", lastRefreshedAt: minutesAgo(5) }, where: { id: maya.profileId } });
    expect(await hideProfile(avery, { buyerProfileId: maya.profileId, reason: "ABOUT_PEOPLE", seen: await state(tx, maya.profileId) })).toEqual({ again: true, name: "Maya Rivera" });
    const row = await tx.buyerProfile.findUniqueOrThrow({ where: { id: maya.profileId } });
    expect(row.hiddenAt!.getTime()).toBeGreaterThan(row.lastRefreshedAt.getTime());
    expect(await told(tx, maya.userId)).toMatchObject([{ body: "Keep your text about the home you want, not about people." }]);
  }));

  it("is not shown the way it was before the buyer changed it once more", () => undone(async (tx) => {
    const [avery, alex, maya] = [await admin(tx), await admin(tx, "Alex Kim"), await buyer(tx)];
    await hideProfile(avery, { buyerProfileId: maya.profileId, reason: "NOT_REAL", seen: await state(tx, maya.profileId) });
    const old = await state(tx, maya.profileId);
    await tx.buyerProfile.update({ data: { lastRefreshedAt: new Date(Date.now() + 5_000) }, where: { id: maya.profileId } });
    expect(await refusal(tx, () => showProfile(avery, { buyerProfileId: maya.profileId, seen: old }))).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("changed after you opened it") });
    await showProfile(avery, { buyerProfileId: maya.profileId, seen: await state(tx, maya.profileId) });
    await showProfile(alex, { buyerProfileId: maya.profileId, seen: old }); // what Alex wants is so already
    expect((await told(tx, maya.userId)).map(({ type }) => type)).toEqual(["PROFILE_RESTORED"]);
    expect(await refusal(tx, () => hideProfile(alex, { buyerProfileId: maya.profileId, reason: "NOT_REAL", seen: old }))).toMatchObject({ message: "This profile is no longer hidden." });
  }));

  it("waits as long as its owner is suspended", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx, "Maya Rivera", { hiddenAt: minutesAgo(9), hiddenReason: "x" })];
    await suspendPerson(avery, { ...REASON, userId: maya.userId });
    const seen = await state(tx, maya.profileId);
    for (const decide of [() => showProfile(avery, { buyerProfileId: maya.profileId, seen }), () => hideProfile(avery, { buyerProfileId: maya.profileId, reason: "NOT_REAL", seen })]) {
      expect(await refusal(tx, decide)).toMatchObject({ code: "CONFLICT", message: "This account is suspended. Restore it first." });
    }
    expect((await told(tx, maya.userId)).map(({ type }) => type)).not.toContain("PROFILE_RESTORED");
  }));

  it("says so when somebody else has hidden it in the meantime", () => undone(async (tx) => {
    const [avery, alex, maya] = [await admin(tx), await admin(tx, "Alex Kim"), await buyer(tx)];
    const decision = { buyerProfileId: maya.profileId, reason: "NOT_REAL", seen: await state(tx, maya.profileId) };
    await hideProfile(avery, decision);
    expect(await refusal(tx, () => hideProfile(alex, decision))).toMatchObject({ message: "Avery already hid this profile." });
  }));

  it("is not hidden for words that its buyer has taken out in the meantime", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx, "Maya Rivera", { bio: "Call me at 310-555-0142.", lastRefreshedAt: minutesAgo(5) })];
    const hide = (seen: string) => hideProfile(avery, { buyerProfileId: maya.profileId, reason: "CONTACT_DETAILS", seen });
    const old = await state(tx, maya.profileId);
    await saveProfile(maya.userId, "about", { bio: "I look for a quiet street." });
    expect(await refusal(tx, () => hide(old))).toMatchObject({ code: "CONFLICT", message: "This changed after you opened it. Look at it again before you decide." });
    expect([await listed(tx, maya.profileId), await told(tx, maya.userId)]).toEqual([true, []]);
    await hide(await state(tx, maya.profileId));
    expect(await listed(tx, maya.profileId)).toBe(false);
  }));

  it("does not promise a draft that sellers find it", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx, "Maya Rivera", { hiddenAt: new Date(), hiddenReason: "x", status: "DRAFT" })];
    await showProfile(avery, { buyerProfileId: maya.profileId, seen: await state(tx, maya.profileId) });
    expect(await told(tx, maya.userId)).toMatchObject([{ body: "", title: "Your buyer profile is no longer hidden" }]);
  }));
});

// A browser sends a request again when its answer got lost.
describe("a decision that arrives a second time", () => {
  it("gets the first answer once more, and nothing happens twice", () => undone(async (tx) => {
    const [avery, id, maya, shut] = [await admin(tx), await asking(tx), await buyer(tx), await person(tx, ["BUYER"])];
    const twice = async <T>(decide: () => Promise<T>) => {
      const first = await decide();
      expect(await decide()).toEqual(first);
    };
    for (const decide of [
      (seen: string) => rejectSeller(avery, { reason: "NO_HOME", seen, userId: id }),
      (seen: string) => approveSeller(avery, { seen, userId: id }),
      (seen: string) => suspendSeller(avery, { note: "Twice.", reason: "OTHER", seen, userId: id }),
      (seen: string) => approveSeller(avery, { seen, userId: id }),
    ]) {
      const seen = await seller_(tx, id);
      await twice(() => decide(seen));
    }
    for (const reason of ["NOT_REAL", "ABOUT_PEOPLE"]) {
      const seen = profileState(await tx.buyerProfile.findUniqueOrThrow({ where: { id: maya.profileId } }));
      await twice(() => hideProfile(avery, { buyerProfileId: maya.profileId, reason, seen }));
    }
    await twice(() => suspendPerson(avery, { ...REASON, userId: shut }));
    expect([await told(tx, id), await told(tx, maya.userId), await logged(tx, id), await logged(tx, maya.profileId), await logged(tx, shut)].map(({ length }) => length)).toEqual([1, 1, 4, 2, 1]);
    expect(await tx.authOperation.count({ where: { userId: shut } })).toBe(1);
  }));

  it("is refused when it says something else than the first one", () => undone(async (tx) => {
    const [avery, id, shut] = [await admin(tx), await asking(tx), await person(tx, ["BUYER"])];
    const seen = await seller_(tx, id);
    await rejectSeller(avery, { reason: "NO_HOME", seen, userId: id });
    for (const other of [() => rejectSeller(avery, { reason: "NAME", seen, userId: id }), () => approveSeller(avery, { seen, userId: id })]) {
      expect(await refusal(tx, other)).toMatchObject({ code: "CONFLICT", message: "You already rejected this seller." });
    }
    await suspendPerson(avery, { ...REASON, userId: shut });
    expect(await refusal(tx, () => suspendPerson(avery, { reason: "DISCRIMINATION", userId: shut }))).toMatchObject({ message: "You already suspended this account." });
  }));
});

it("reaches every person's homes and deals only through the database's own rules", () => undone(async (tx) => {
  // A suspended seller's home is not ready for anybody, whatever its papers say.
  const [avery, nora] = [await admin(tx), await seller(tx)];
  const homeId = await home(tx, nora);
  const maya = await buyer(tx);
  await suspendPerson(avery, { ...REASON, userId: nora });
  const [{ refused }] = await prisma.$queryRaw<{ refused: string | null }[]>`SELECT app_private.invite_refusal(${nora}::uuid, ${maya.profileId}, ${homeId}) AS refused`;
  expect(refused).toBe("SELLER_NOT_READY");
}));
