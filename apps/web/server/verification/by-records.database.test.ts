import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOSED } from "../account/door";
import { suspendPerson } from "../admin/accounts";
import { admin, logged, told } from "../admin/fixtures.test-helper";
import type { Tx } from "../core/db";
import { sendForReview, verifyOwnHome } from "../homes/ownership";
import { home, person, sessionUser, undone } from "../test/database";
import { verifyByRecords, verifyHomesOf } from "./by-records";
import { homeCase } from "./home-case";
import { rejectHome } from "./homes";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

/** The address on the ID, as Stripe answers it. */
let address: Record<string, unknown> | null;
beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
  vi.stubEnv("STRIPE_LOCAL_ORIGIN", "http://127.0.0.1:12111");
  vi.stubEnv("MELISSA_LICENSE_KEY", "");
  address = { city: "Pasadena", line1: "1248 GROVE AVENUE", line2: null, postal_code: "91104" };
  vi.stubGlobal("fetch", async () => Response.json({ id: "vs", status: "verified", verified_outputs: { address, first_name: "NORA", last_name: "ELLISON" } }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** A new seller nobody has decided about, with a checked ID and a home they have not shown anything for. */
async function setting(tx: Tx, { facts = {}, id = "NORA ELLISON", owner = "ELLISON NORA & JAMES" }: { facts?: Record<string, unknown>; id?: string | null; owner?: string | null } = {}) {
  const sellerId = await person(tx, ["SELLER"], "Nora Ellison");
  if (id) {
    await tx.identityCheck.create({
      data: { amountCents: 1_900, expiresAt: new Date(Date.now() + 86_400_000), nameOnId: id, paidAt: new Date(), status: "VERIFIED", userId: sellerId, verificationSessionId: `vs_${crypto.randomUUID()}`, verifiedAt: new Date() },
    });
  }
  const homeId = await home(tx, sellerId, { addressLine1: "1248 Grove Ave", city: "Pasadena", zip: "91104", ...facts });
  await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "NOT_SUBMITTED", ...(owner ? { recordOwner: owner, recordOwnerVersion: 1 } : {}) }, where: { id: homeId } });
  await tx.propertyVerificationDecision.deleteMany({ where: { propertyId: homeId } });
  return { homeId, sellerId };
}
const statusOf = async (tx: Tx, id: string) => (await tx.sellerProperty.findUniqueOrThrow({ where: { id } })).ownershipVerificationStatus;

describe("a home without papers", () => {
  it("is verified when the checked ID and the county name the same person at the same address, and opens the directory", () => undone(async (tx) => {
    const { homeId, sellerId } = await setting(tx);
    const user = (await sessionUser(tx, sellerId))!;
    expect(await verifyOwnHome(user, { homeId, statement: "yes", version: 1 })).toBe("VERIFIED");
    // Pressed twice.
    expect(await verifyOwnHome(user, { homeId, version: 1 })).toBe("VERIFIED");
    expect(await statusOf(tx, homeId)).toBe("APPROVED");
    expect(await tx.sellerAccess.findUniqueOrThrow({ where: { userId: sellerId } })).toMatchObject({ reviewedByUserId: null, status: "APPROVED" });
    expect((await told(tx, sellerId)).map(({ type }) => type)).toContain("HOME_VERIFIED");
    expect(await logged(tx, homeId)).toMatchObject([{ action: "home.matched", actorUserId: null }]);
  }));

  it.each([
    ["the ID shows another address", async () => { address = { city: "Pasadena", line1: "1250 GROVE AVENUE", line2: null, postal_code: "91104" }; }, {}],
    ["the ID shows no address", async () => { address = null; }, {}],
    ["the county names somebody else", async () => undefined, { owner: "RIVERA JOSE" }],
    ["the county names a trust that could be anybody's", async () => undefined, { owner: "ELLISON FAMILY TRUST" }],
    ["the county has no name", async () => undefined, { owner: null }],
    ["no ID was checked", async () => undefined, { id: null }],
    ["Stripe's own test keys are in use", async () => { vi.stubEnv("STRIPE_LOCAL_ORIGIN", ""); }, {}],
  ])("waits for a paper when %s", (_why, change, facts) => undone(async (tx) => {
    const { homeId, sellerId } = await setting(tx, facts);
    await change();
    await tx.sellerProperty.update({ data: { attestationVersion: "1", authorityAttestedAt: new Date(), authorityAttestedByUserId: sellerId, authorityAttestedIdentityVersion: 1 }, where: { id: homeId } });
    expect(await verifyByRecords(homeId)).toBe(false);
    expect(await statusOf(tx, homeId)).toBe("NOT_SUBMITTED");
  }));

  it("is asked for one paper once the ID is checked, and once only", () => undone(async (tx) => {
    const { homeId, sellerId } = await setting(tx, { owner: "ELLISON FAMILY TRUST" });
    const lines = async () => (await told(tx, sellerId)).map(({ href, title, type }) => ({ href, title, type }));
    await verifyHomesOf(sellerId);
    await verifyHomesOf(sellerId);
    expect(await lines()).toEqual([{ href: `/seller/properties/${homeId}/edit#ownership`, title: "1248 Grove Ave needs one paper", type: "HOME_NEEDS_PAPER" }]);
  }));

  it("never goes against what an admin has said, nor against another claim to the address", () => undone(async (tx) => {
    const avery = await admin(tx);
    const { homeId, sellerId } = await setting(tx);
    const user = (await sessionUser(tx, sellerId))!;
    await verifyOwnHome(user, { homeId, statement: "yes", version: 1 });
    await rejectHome(avery, { propertyId: homeId, reason: "NEW_OWNER", seen: (await homeCase(homeId, avery))!.seen });
    expect(await verifyByRecords(homeId)).toBe(false);
    // Nor for the same address after another one in between, or for another home of theirs.
    await tx.sellerProperty.update({ data: { addressLine1: "77 Oak Street" }, where: { id: homeId } });
    const { identityVersion } = await tx.sellerProperty.update({ data: { addressLine1: "1248 Grove Ave" }, where: { id: homeId } });
    expect(identityVersion).toBe(3);
    await tx.sellerProperty.update({ data: { recordOwner: "ELLISON NORA", recordOwnerVersion: identityVersion }, where: { id: homeId } });
    expect(await verifyOwnHome(user, { homeId, statement: "yes", version: identityVersion })).toBe("PAPER");
    expect(await statusOf(tx, homeId)).toBe("NOT_SUBMITTED");

    const twin = await setting(tx);
    const other = await setting(tx, { id: null });
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: other.homeId } });
    expect(await verifyOwnHome((await sessionUser(tx, twin.sellerId))!, { homeId: twin.homeId, statement: "yes", version: 1 })).toBe("PAPER");
    expect(await statusOf(tx, twin.homeId)).toBe("NOT_SUBMITTED");
  }));

  it("is not verified for somebody who was refused or shut out with another account, nor where anybody was refused", () => undone(async (tx) => {
    const avery = await admin(tx);
    const first = await setting(tx);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: first.homeId } });
    await verifyOwnHome((await sessionUser(tx, first.sellerId))!, { homeId: first.homeId, statement: "yes", version: 1 });
    await suspendPerson(avery, { reason: "FALSE_INFORMATION", userId: first.sellerId });
    await tx.sellerProperty.update({ data: { archivedAt: new Date(), ownershipVerificationStatus: "NOT_SUBMITTED" }, where: { id: first.homeId } });
    const tries = async ({ homeId, sellerId }: { homeId: string; sellerId: string }) => verifyOwnHome((await sessionUser(tx, sellerId))!, { homeId, statement: "yes", version: 1 });
    // The same person with a new account, also when the account goes by another name.
    const again = await setting(tx);
    await tx.user.update({ data: { name: "Lena Ellis" }, where: { id: again.sellerId } });
    expect(await tries(again)).toBe("PAPER");
    // Closing an account is no reason to doubt anybody.
    await tx.user.update({ data: { suspendedByUserId: null, suspendedReason: CLOSED }, where: { id: first.sellerId } });
    await tx.propertyVerificationDecision.deleteMany({ where: { propertyId: first.homeId } });
    expect(await tries(again)).toBe("VERIFIED");

    await rejectHome(avery, { propertyId: again.homeId, reason: "NEW_OWNER", seen: (await homeCase(again.homeId, avery))!.seen });
    const stranger = await setting(tx, { id: "OMAR HADDAD", owner: "HADDAD OMAR" });
    await tx.user.update({ data: { name: "Omar Haddad" }, where: { id: stranger.sellerId } });
    expect(await tries(stranger)).toBe("PAPER");
  }));

  it("still needs its paper when it is sent for a review", () => undone(async (tx) => {
    const { homeId, sellerId } = await setting(tx, { owner: "ELLISON FAMILY TRUST" });
    await expect(sendForReview((await sessionUser(tx, sellerId))!, { homeId, statement: "yes", version: 1 })).rejects.toMatchObject({ code: "INVALID", message: "Add a tax bill or deed first." });
  }));
});
