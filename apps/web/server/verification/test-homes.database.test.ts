import { afterEach, describe, expect, it, vi } from "vitest";
import { approveSeller, sellerState } from "../admin/accounts";
import { admin, logged, sentHome, testingOn, told } from "../admin/fixtures.test-helper";
import type { Tx } from "../core/db";
import { findDeals } from "../deals/deals";
import { buyer, home, invite, refusal, seller, undone } from "../test/database";
import { approveTestHome, clearTestApprovals, endTestHome } from "./test-homes";

afterEach(() => vi.unstubAllEnvs());

const ready = async (tx: Tx, id: string) => (await tx.$queryRaw<unknown[]>`SELECT 1 FROM app_private.ready_homes WHERE property_id = ${id}`).length > 0;
const unverified = async (tx: Tx, ownerId: string) => {
  const id = await home(tx, ownerId);
  await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "NOT_SUBMITTED" }, where: { id } });
  return id;
};

describe("a test approval", () => {
  it("exists only in testing mode, whatever a page shows", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const id = await unverified(tx, nora);
    expect(await refusal(tx, () => approveTestHome(avery, id))).toMatchObject({ code: "NOT_FOUND" });
    testingOn();
    for (let times = 0; times < 2; times += 1) await approveTestHome(avery, id);
    expect(await ready(tx, id)).toBe(true);
    // It opens the home and verifies nothing.
    expect(await tx.sellerProperty.findUniqueOrThrow({ where: { id } })).toMatchObject({ ownershipVerificationStatus: "NOT_SUBMITTED", testApprovedVersion: 1 });
    expect(await tx.propertyVerificationDecision.count({ where: { propertyId: id } })).toBe(0);
    expect(await told(tx, nora)).toEqual([]);
    expect(await logged(tx, id)).toMatchObject([{ action: "home.test_approved" }]);
  }));

  it("counts for the present address only", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const id = await unverified(tx, nora);
    testingOn();
    await approveTestHome(avery, id);
    await tx.sellerProperty.update({ data: { addressLine1: "9 Another Street" }, where: { id } });
    expect(await ready(tx, id)).toBe(false);
    expect(await refusal(tx, () => approveTestHome(avery, id))).toMatchObject({ message: "The seller has to confirm first that this home is theirs to sell." });
  }));

  it("does not touch a review that is under way, and is not for verified or archived homes", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    testingOn();
    const { homeId } = await sentHome(tx, nora);
    await approveTestHome(avery, homeId);
    expect(await tx.sellerProperty.findUniqueOrThrow({ where: { id: homeId } })).toMatchObject({ ownershipVerificationStatus: "PENDING" });
    expect(await refusal(tx, async () => approveTestHome(avery, await home(tx, nora)))).toMatchObject({ message: "This home is verified already." });
    const archived = await unverified(tx, nora);
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: archived } });
    expect(await refusal(tx, () => approveTestHome(avery, archived))).toMatchObject({ message: "This home is archived." });
  }));

  it("can be ended, also after testing mode is off", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const id = await unverified(tx, nora);
    testingOn();
    await approveTestHome(avery, id);
    vi.unstubAllEnvs();
    for (let times = 0; times < 2; times += 1) await endTestHome(avery, id);
    expect(await ready(tx, id)).toBe(false);
    expect((await logged(tx, id)).map(({ action }) => action)).toEqual(["home.test_approved", "home.test_ended"]);
    expect(await refusal(tx, () => endTestHome(avery, "nothing"))).toMatchObject({ code: "NOT_FOUND" });
  }));
});

describe("once testing mode is off", () => {
  const cleared = (tx: Tx) => tx.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, select: { actorUserId: true, metadata: true }, where: { action: "testing_mode.cleared" } });
  /** An approval of an admin has a date, one of testing mode has none. */
  const approvedOn = (tx: Tx, userId: string, reviewedAt: Date | null) => tx.sellerAccess.update({ data: { reviewedAt }, where: { userId } });

  it("what it gave away ends, and nothing that was really checked", () => undone(async (tx) => {
    await clearTestApprovals(); // whatever lies around here
    const before = (await cleared(tx)).length;
    const [avery, nora, sam, maya] = [await admin(tx), await seller(tx), await seller(tx, "Sam Tester"), await buyer(tx)];
    await approvedOn(tx, sam, null);
    const [real, test, sams] = [await home(tx, nora), await unverified(tx, nora), await home(tx, sam)];
    const badges = [["PRE_APPROVED", true], ["VERIFIED_FUNDS", false]] as const;
    for (const [badgeType, isTest] of badges) await tx.buyerBadge.create({ data: { badgeType, buyerProfileId: maya.profileId, isTest } });
    const deals: string[] = [];
    testingOn();
    await approveTestHome(avery, test);
    for (const [propertyId, sellerId] of [[real, nora], [test, nora], [sams, sam]] as const) deals.push((await invite(tx, { profileId: maya.profileId, propertyId, sellerId })).inviteId);
    const holds = async () => { const found = await findDeals(tx, deals); return deals.map((id) => { const { hold, phase } = found.find(({ inviteId }) => inviteId === id)!; return [phase, hold]; }); };
    const news = async () => [...await told(tx, nora), ...await told(tx, sam), ...await told(tx, maya.userId)].length;
    const known = await news();

    // As long as it is on, everything stays as it is.
    expect(await clearTestApprovals()).toEqual({});
    expect(await holds()).toEqual([["WAITING", null], ["WAITING", null], ["WAITING", null]]);

    vi.unstubAllEnvs();
    expect(await clearTestApprovals()).toEqual({ badges: 1, homes: 1, sellers: 1 });
    expect([await ready(tx, real), await ready(tx, test)]).toEqual([true, false]);
    expect(await tx.sellerAccess.findMany({ orderBy: { status: "asc" }, select: { status: true, userId: true }, where: { userId: { in: [nora, sam] } } })).toEqual([
      { status: "PENDING", userId: sam }, { status: "APPROVED", userId: nora },
    ]);
    expect(await tx.buyerBadge.findMany({ orderBy: { badgeType: "asc" }, select: { badgeType: true, status: true }, where: { buyerProfileId: maya.profileId } })).toEqual([
      { badgeType: "PRE_APPROVED", status: "REVOKED" }, { badgeType: "VERIFIED_FUNDS", status: "ACTIVE" },
    ]);
    // What rests on it waits, and is there again after a real approval.
    expect(await holds()).toEqual([["WAITING", null], ["WAITING", "HOME"], ["WAITING", "SELLER"]]);
    expect(await news()).toBe(known);

    // Every minute from then on: nothing to do, and nothing written down.
    for (let times = 0; times < 2; times += 1) expect(await clearTestApprovals()).toEqual({});
    const entries = await cleared(tx);
    expect(entries).toHaveLength(before + 1);
    expect(entries).toContainEqual({ actorUserId: null, metadata: { badges: 1, homes: 1, sellers: 1 } });
  }));

  it("a seller an admin approves in the meantime stays approved", () => undone(async (tx) => {
    await clearTestApprovals();
    const [avery, sam] = [await admin(tx), await seller(tx, "Sam Tester")];
    await approvedOn(tx, sam, null);
    await clearTestApprovals();
    await approveSeller(avery, { seen: sellerState(await tx.sellerAccess.findUnique({ where: { userId: sam } })), userId: sam });
    expect(await clearTestApprovals()).toEqual({});
    expect(await tx.sellerAccess.findUniqueOrThrow({ where: { userId: sam } })).toMatchObject({ reviewedByUserId: avery, status: "APPROVED" });
  }));
});
