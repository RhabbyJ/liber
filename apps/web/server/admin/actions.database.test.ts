import { describe, expect, it, vi } from "vitest";
import { date } from "../../lib/format";
import type { Tx } from "../core/db";
import { as, buyer, form, inDays, person, seller, undone, waitingDeal } from "../test/database";
import { documentCase } from "../verification/document-case";
import { homeCase } from "../verification/home-case";
import * as actions from "./actions";
import { admin, beenHere, buyerPaper, minutesAgo, sentHome } from "./fixtures.test-helper";
import { personPage } from "./person";
import { updateSignIns } from "./sign-in";

// It talks to Supabase, see sign-in.database.test.ts.
vi.mock("./sign-in", async (importOriginal) => ({ ...await importOriginal<typeof import("./sign-in")>(), updateSignIns: vi.fn(async () => ({ failed: 0, updated: 1 })) }));

/** Nothing but what the test itself sends in. */
async function emptyDesk(tx: Tx) {
  await tx.sellerAccess.updateMany({ data: { status: "APPROVED" }, where: { status: "PENDING" } });
  await tx.sellerProperty.updateMany({ data: { ownershipVerificationStatus: "NOT_SUBMITTED" }, where: { ownershipVerificationStatus: "PENDING" } });
}

/** Somebody an admin has turned down before. A new seller waits for nobody: a verified home opens everything. */
async function asking(tx: Tx, name: string, ago: number) {
  const id = await person(tx, ["SELLER"], name);
  await tx.$executeRaw`INSERT INTO public."SellerAccess" (id, "userId", status, "reviewedAt", "updatedAt") VALUES (${id}, ${id}::uuid, 'PENDING', ${minutesAgo(ago + 60)}, ${minutesAgo(ago)})
    ON CONFLICT ("userId") DO UPDATE SET status = 'PENDING', "reviewedAt" = excluded."reviewedAt", "updatedAt" = excluded."updatedAt"`;
  return id;
}

const stateOf = async (userId: string) => (await personPage(userId, userId))!.seller!.seen;

describe("the decisions of admins", () => {
  it("do not exist for anybody else", () => undone(async (tx) => {
    const { buyerId, inviteId, profileId, propertyId, sellerId } = await waitingDeal(tx);
    const fields = form({
      badgeId: inviteId, buyerProfileId: profileId, documentId: propertyId, inviteId, propertyId, name: "Nora Else", reason: "OTHER", note: "x", reportId: sellerId, seen: "", steps: "HIDE", userId: sellerId, validUntil: "2027-01-31",
    });
    for (const [name, action] of Object.entries(actions)) {
      if (name === "askForAccess") continue;
      expect([name, await action(null, fields)]).toMatchObject([name, { code: "SIGNED_OUT", ok: false }]);
      for (const outsider of [buyerId, sellerId]) expect([name, await as(outsider, () => action(null, fields))]).toMatchObject([name, { code: "NOT_FOUND", ok: false }]);
    }
    expect(await tx.adminAuditLog.count({ where: { targetId: { in: [buyerId, sellerId, profileId, propertyId] } } })).toBe(0);
  }));

  it("open the next case of the list they came from, and the desk after the last", () => undone(async (tx) => {
    await emptyDesk(tx);
    const [avery, first, second] = [await admin(tx), await asking(tx, "First Seller", 20), await asking(tx, "Second Seller", 10)];
    const { homeId } = await sentHome(tx, await seller(tx), { addressLine1: "12 Oak Street", ago: 30 });
    const approve = async (userId: string) => as(avery, async () => actions.approveSeller(null, form({ seen: await stateOf(userId), show: "sellers", userId })));
    expect(await approve(first)).toEqual({
      link: { href: `/admin/people/${first}?show=sellers`, label: "Open" }, message: "First Seller is approved", next: `/admin/people/${second}?show=sellers`, ok: true,
    });
    expect(await approve(second)).toMatchObject({ next: "/admin", ok: true });
    expect(await as(avery, async () => actions.rejectHome(null, form({
      propertyId: homeId, reason: "PAPER_OLD", seen: (await homeCase(homeId, avery))!.seen, show: "homes",
    })))).toMatchObject({ link: { href: `/admin/homes/${homeId}?show=homes` }, message: "Nora Ellison's home 12 Oak Street was rejected", next: "/admin", ok: true });
  }));

  it("lead on in the same way when the browser asks a second time, because the first answer got lost", () => undone(async (tx) => {
    await emptyDesk(tx);
    const [avery, first, second] = [await admin(tx), await asking(tx, "First Seller", 20), await asking(tx, "Second Seller", 10)];
    const fields = { seen: await stateOf(first), show: "sellers", userId: first };
    for (let times = 0; times < 2; times += 1) {
      expect(await as(avery, () => actions.approveSeller(null, form(fields)))).toMatchObject({ next: `/admin/people/${second}?show=sellers`, ok: true });
    }
  }));

  it("stay on the page when it was not opened from the desk, and while something else about it waits", () => undone(async (tx) => {
    const [avery, one, both] = [await admin(tx), await asking(tx, "One Seller", 5), await buyer(tx, "Bo Both")];
    expect(await as(avery, async () => actions.approveSeller(null, form({ seen: await stateOf(one), userId: one })))).toEqual({ message: "One Seller is approved", ok: true });

    await tx.user.update({ data: { roles: ["BUYER", "SELLER"] }, where: { id: both.userId } });
    await tx.sellerAccess.upsert({ create: { status: "PENDING", userId: both.userId }, update: { status: "PENDING" }, where: { userId: both.userId } });
    await tx.buyerProfile.update({ data: { hiddenAt: minutesAgo(60), hiddenReason: "x", lastRefreshedAt: minutesAgo(30) }, where: { id: both.profileId } });
    expect(await as(avery, async () => actions.approveSeller(null, form({ seen: await stateOf(both.userId), show: "all", userId: both.userId })))).toEqual({ message: "Bo Both is approved", ok: true });
  }));

  it("tell the second of two admins who was faster", () => undone(async (tx) => {
    const [avery, alex, userId] = [await admin(tx), await admin(tx, "Alex Kim"), await asking(tx, "Paul Pending", 5)];
    const seen = await stateOf(userId);
    await as(alex, () => actions.approveSeller(null, form({ seen, userId })));
    expect(await as(avery, () => actions.rejectSeller(null, form({ reason: "NO_HOME", seen, show: "sellers", userId })))).toMatchObject({ code: "CONFLICT", message: "Alex already approved this seller.", ok: false });
  }));

  it("need a reason, in own words for another one", () => undone(async (tx) => {
    const [avery, userId] = [await admin(tx), await seller(tx)];
    const suspend = (fields: Record<string, string>) => as(avery, () => actions.suspendPerson(null, form({ userId, ...fields })));
    expect(await suspend({})).toMatchObject({ code: "INVALID", errors: { reason: "Choose a reason." } });
    expect(await suspend({ reason: "OTHER" })).toMatchObject({ code: "INVALID", errors: { note: "Say why in your own words." } });
    expect(updateSignIns).not.toHaveBeenCalled();
    expect(await suspend({ note: "Two accounts.", reason: "OTHER" })).toEqual({ message: "Nora Ellison is suspended", ok: true });
    expect(updateSignIns).toHaveBeenCalledExactlyOnceWith({ deadline: expect.any(Number), userId });
  }));

  // Who decides case after case has nothing but this sentence to see that it was the right one.
  it("name whom they were about, what it did and what became of what was going on", () => undone(async (tx) => {
    const [avery, deal] = [await admin(tx), await waitingDeal(tx)];
    const paper = await buyerPaper(tx, { profileId: deal.profileId, userId: deal.buyerId });
    const { homeId } = await sentHome(tx, deal.sellerId, { addressLine1: "12 Oak Street" });
    const badge = async () => ({ documentId: paper, seen: (await documentCase(paper, avery))!.seen });
    const house = async () => ({ propertyId: homeId, seen: (await homeCase(homeId, avery))!.seen });
    const profile = async () => ({ buyerProfileId: deal.profileId, seen: (await personPage(deal.buyerId, avery))!.buyer!.seen });
    const access = async () => ({ seen: await stateOf(deal.sellerId), userId: deal.sellerId });
    const said = [
      [actions.approveDocument, async () => ({ ...await badge(), covers: "$1.2m", validUntil: inDays(30) }), `Badge given to Maya Rivera: Pre-approved, up to $1,200,000 until ${date(`${inDays(30)}T12:00:00Z`)}`],
      [actions.approveDocument, async () => ({ ...await badge(), covers: "900k", noDate: "on" }), `Maya Rivera's badge Pre-approved counts up to $900,000 until ${date(`${inDays(90)}T12:00:00Z`)} now`],
      [actions.rejectDocument, async () => ({ ...await badge(), reason: "NO_LONGER_VALID" }), "Maya Rivera's badge Pre-approved has ended"],
      [actions.rejectDocument, async () => ({ ...await badge(), reason: "EXPIRED" }), "Maya Rivera's pre-approval letter was rejected"],
      [actions.approveHome, house, "Nora Ellison's home 12 Oak Street is verified"],
      [actions.rejectHome, async () => ({ ...await house(), reason: "MISTAKE" }), "Nora Ellison's home 12 Oak Street is no longer verified"],
      [actions.hideProfile, async () => ({ ...await profile(), reason: "NOT_REAL" }), "Maya Rivera's profile is hidden"],
      [actions.showProfile, profile, "Maya Rivera's profile is no longer hidden"],
      [actions.suspendSeller, async () => ({ ...await access(), reason: "MESSAGES" }), "Nora Ellison's seller access is on hold"],
      [actions.approveSeller, access, "Nora Ellison can sell again"],
      [actions.suspendPerson, async () => ({ reason: "MESSAGES", userId: deal.sellerId }), "Nora Ellison is suspended, 1 invite ended"],
      [actions.restorePerson, async () => ({ seen: (await personPage(deal.sellerId, avery))!.seen, userId: deal.sellerId }), "Nora Ellison's account is active again"],
      [actions.changeName, async () => ({ name: " Nora  Ellison Rey ", seen: "Nora Ellison", userId: deal.sellerId }), "The name is Nora Ellison Rey now"],
      [actions.makeAdmin, async () => ({ userId: deal.sellerId }), "Nora Ellison Rey is an admin now"],
      [actions.removeAdmin, async () => ({ userId: deal.sellerId }), "Nora Ellison Rey is no longer an admin"],
    ] as const;
    await beenHere(tx, deal.sellerId);
    for (const [run, fields, message] of said) expect(await as(avery, async () => run(null, form(await fields())))).toEqual({ message, ok: true });
  }));

  it("take no name an account can't have", () => undone(async (tx) => {
    const [avery, userId] = [await admin(tx), await person(tx, ["BUYER"], "Maya Rivera")];
    expect(await as(avery, () => actions.changeName(null, form({ name: " ", seen: "Maya Rivera", userId })))).toMatchObject({ code: "INVALID", errors: { name: expect.any(String) }, ok: false });
  }));
});

it("lets a rejected seller ask again three times in a week", () => undone(async (tx) => {
  const nora = await person(tx, ["SELLER"], "Nora Again");
  const ask = async () => {
    await tx.sellerAccess.upsert({ create: { reason: "x", status: "REJECTED", userId: nora }, update: { reason: "x", status: "REJECTED" }, where: { userId: nora } });
    return as(nora, () => actions.askForAccess(null, form({})));
  };
  for (let index = 0; index < 3; index += 1) expect(await ask()).toMatchObject({ ok: true });
  expect(await ask()).toMatchObject({ code: "RATE_LIMITED", ok: false });
  expect(await tx.sellerAccess.findUnique({ select: { reason: true, status: true }, where: { userId: nora } })).toEqual({ reason: "x", status: "REJECTED" });
}));
