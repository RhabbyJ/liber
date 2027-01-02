import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { admin, buyerPaper, homePaper, logged, reportedMessage } from "../admin/fixtures.test-helper";
import { closeAccount, personState, restorePerson, suspendPerson } from "../admin/accounts";
import type { Tx } from "../core/db";
import { openDeal, sentLetter } from "../loi/letters.test-helper";
import { buyer, home, person, refusal, undone, write } from "../test/database";
import { myData } from "./data";
import { COMES_BACK_DAYS } from "./door";
import { eraseAccount, eraseClosed } from "./erase";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

/** Stripe, as far as we ask it: what was asked, and whether it is there. */
let asked: string[];
let isDown: boolean;
beforeEach(() => {
  asked = [];
  isDown = false;
  vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
  vi.stubGlobal("fetch", async (address: string, { method }: RequestInit) => {
    asked.push(`${method} ${new URL(address).pathname}`);
    return isDown ? Response.json({ error: { type: "api_error" } }, { status: 500 }) : Response.json({ id: "x" });
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const account = (tx: Tx, id: string) => tx.user.findUniqueOrThrow({ where: { id } });
const closedLongAgo = async (tx: Tx, id: string, days = COMES_BACK_DAYS + 1) => {
  await closeAccount(id);
  await tx.user.update({ data: { suspendedAt: new Date(Date.now() - days * 86_400_000) }, where: { id } });
};
const files = async (tx: Tx, ids: string[]) => (await tx.uploadSession.findMany({ select: { id: true, status: true }, where: { id: { in: ids } } })).map(({ status }) => status);

describe("deleting an account", () => {
  it("leaves nothing personal of a seller, and the chat with the buyer", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, propertyId, sellerId } = await openDeal(tx);
    const { id: messageId } = await write(tx, conversationId, sellerId, "Come and see it");
    const other = await home(tx, sellerId);
    const papers = [await homePaper(tx, { homeId: propertyId, sellerId }, "GOVERNMENT_ID"), await homePaper(tx, { homeId: other, sellerId }, "PROPERTY_ADDRESS_PROOF")];
    const { id: photo } = await tx.propertyImage.create({ data: { propertyId, propertyIdentityVersion: 1, storagePath: `${sellerId}/photo`, widths: [640] }, select: { id: true } });
    const check = await tx.identityCheck.create({
      data: { amountCents: 1_900, expiresAt: new Date(Date.now() + 1e9), nameOnId: "JANE SELLER", paidAt: new Date(), status: "VERIFIED", userId: sellerId, verificationSessionId: `vs_${sellerId}`, verifiedAt: new Date() },
    });
    await tx.sellerSubscription.create({
      data: { createdAt: new Date(), customerId: `cus_${sellerId}`, id: `sub_${sellerId}`, isLive: false, plan: "PLUS", readAt: new Date(), renews: false, status: "ENDED", until: new Date(), userId: sellerId },
    });
    await tx.adminAuditLog.create({ data: { action: "home.approved", metadata: { address: "12 Test Grove Ave", version: 1 }, targetId: propertyId, targetType: "home" } });
    await tx.sellerBuyerMark.create({ data: { buyerProfileId: (await buyer(tx, "Ben Okafor")).profileId, note: "Call Ben", sellerId } });
    await tx.$executeRaw`INSERT INTO auth.identities (provider_id, user_id, identity_data, provider) VALUES (${sellerId}, ${sellerId}::uuid, '{"email":"nora@test.invalid"}', 'email')`;
    await closedLongAgo(tx, sellerId);

    await eraseAccount(sellerId, null);

    expect(asked.sort()).toEqual([`DELETE /v1/customers/cus_${sellerId}`, `POST /v1/identity/verification_sessions/vs_${sellerId}/redact`]);
    expect(await account(tx, sellerId)).toMatchObject({ email: `${sellerId}@deleted.invalid`, lastActiveAt: null, name: null, roles: [], status: "SUSPENDED" });
    expect((await account(tx, sellerId)).erasedAt).not.toBeNull();
    const [login] = await tx.$queryRaw<object[]>`
      SELECT email, encrypted_password, raw_user_meta_data, (SELECT count(*)::int FROM auth.identities WHERE user_id = ${sellerId}::uuid) AS identities,
        (SELECT count(*)::int FROM auth.sessions WHERE user_id = ${sellerId}::uuid) AS sessions FROM auth.users WHERE id = ${sellerId}::uuid`;
    expect(login).toEqual({ email: `${sellerId}@deleted.invalid`, encrypted_password: null, identities: 0, raw_user_meta_data: {}, sessions: 0 });
    // The home somebody was invited to keeps its address, which they have in the chat. The other one is gone.
    expect(await tx.sellerProperty.findMany({ select: { description: true, id: true, ownershipVerificationStatus: true, price: true, recordOwner: true }, where: { ownerUserId: sellerId } }))
      .toEqual([{ description: null, id: propertyId, ownershipVerificationStatus: "NOT_SUBMITTED", price: null, recordOwner: null }]);
    expect(await tx.verificationDocument.count({ where: { userId: sellerId } }) + await tx.propertyImage.count({ where: { propertyId } })).toBe(0);
    expect(await files(tx, [...papers, photo])).toEqual(["UPLOADED", "UPLOADED", "UPLOADED"]);
    expect(await tx.identityCheck.findUnique({ select: { amountCents: true, nameOnId: true, redactedAt: true }, where: { id: check.id } })).toMatchObject({ amountCents: 1_900, nameOnId: "", redactedAt: expect.any(Date) });
    for (const count of [
      tx.notification.count({ where: { userId: sellerId } }), tx.emailOutbox.count({ where: { userId: sellerId } }), tx.sellerAccess.count({ where: { userId: sellerId } }),
      tx.sellerBuyerMark.count({ where: { sellerId } }),
    ]) expect(await count).toBe(0);
    expect((await logged(tx, propertyId)).map(({ metadata }) => metadata)).toEqual([{ version: 1 }]);
    expect((await logged(tx, sellerId)).at(-1)).toMatchObject({ action: "person.erased", actorUserId: null });
    // The buyer still has all of it.
    expect(await tx.message.findUnique({ select: { body: true }, where: { id: messageId } })).toEqual({ body: "Come and see it" });
    expect(await tx.invite.count({ where: { id: inviteId } })).toBe(1);
    expect((await account(tx, buyerId)).name).toBe("Maya Rivera");
  }));

  it("takes the chats and letters along once the other side is gone as well", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, profileId, propertyId, sellerId } = await sentLetter(tx);
    await buyerPaper(tx, { profileId, userId: buyerId }, { status: "APPROVED" });
    const count = async () => [
      await tx.conversation.count({ where: { id: conversationId } }), await tx.message.count({ where: { conversationId } }), await tx.loiRevision.count({ where: { negotiationId: letterId } }),
      await tx.buyerProfile.count({ where: { id: profileId } }), await tx.sellerProperty.count({ where: { id: propertyId } }),
    ];
    await closedLongAgo(tx, buyerId);
    await eraseAccount(buyerId, null);
    expect(await count()).toEqual([1, expect.any(Number), 1, 1, 1]);
    expect(await tx.buyerProfile.findUnique({ select: { bio: true, budgetMax: true, desiredServiceAreas: true, homeTypes: true, status: true }, where: { id: profileId } }))
      .toEqual({ bio: null, budgetMax: null, desiredServiceAreas: [], homeTypes: [], status: "DRAFT" });
    await closedLongAgo(tx, sellerId);
    await eraseAccount(sellerId, null);
    expect(await count()).toEqual([0, 0, 0, 0, 0]);
    expect(await tx.loiNegotiation.count({ where: { id: letterId } })).toBe(0);
  }));

  it("waits for an open report, a running plan and Stripe", () => undone(async (tx) => {
    const avery = await admin(tx);
    const { buyerId, conversationId, sellerId } = await openDeal(tx);
    expect((await refusal(tx, () => eraseAccount(sellerId, avery))).message).toMatch(/in use/);
    const { reportId } = await reportedMessage(tx, { buyerId, conversationId, sellerId });
    await closedLongAgo(tx, sellerId);
    expect((await refusal(tx, () => eraseAccount(sellerId, avery))).message).toMatch(/report/);
    await tx.messageReport.update({ data: { resolution: "x", reviewedAt: new Date(), reviewedByUserId: avery, status: "DISMISSED" }, where: { id: reportId } });
    const plan = { createdAt: new Date(), customerId: "cus_1", id: `sub_${sellerId}`, isLive: false, plan: "PLUS", readAt: new Date(), renews: false, until: new Date(), userId: sellerId } as const;
    await tx.sellerSubscription.create({ data: { ...plan, status: "ACTIVE" } });
    expect((await refusal(tx, () => eraseAccount(sellerId, avery))).message).toMatch(/plan/);
    await tx.sellerSubscription.update({ data: { status: "ENDED" }, where: { id: plan.id } });
    isDown = true;
    expect((await refusal(tx, () => eraseAccount(sellerId, avery))).message).toMatch(/can't be reached/);
    expect((await account(tx, sellerId)).erasedAt).toBeNull();
    isDown = false;
    await eraseAccount(sellerId, avery);
    // What was reported stays for the one who reported it.
    expect(await tx.messageReport.count({ where: { id: reportId } })).toBe(1);
  }));

  it("is for good, and only for the suspension that was seen", () => undone(async (tx) => {
    const [avery, id] = [await admin(tx), await person(tx, ["BUYER"], "Maya Rivera")];
    await suspendPerson(avery, { reason: "MESSAGES", userId: id });
    expect((await refusal(tx, () => eraseAccount(id, avery, "SUSPENDED~1"))).message).toMatch(/changed after you opened it/);
    await eraseAccount(id, avery, personState(await account(tx, id)));
    expect((await refusal(tx, () => eraseAccount(id, avery))).message).toMatch(/no longer available/);
    expect((await refusal(tx, async () => restorePerson(avery, { seen: personState(await account(tx, id)), userId: id }))).message).toMatch(/deleted/);
  }));
});

describe("closed accounts", () => {
  it("are deleted after 30 days, suspended ones never by themselves", () => undone(async (tx) => {
    const avery = await admin(tx);
    const [old, fresh, suspended] = [await person(tx, ["BUYER"], "Old One"), await person(tx, ["BUYER"], "New One"), await person(tx, ["BUYER"], "Bad One")];
    await closedLongAgo(tx, old);
    await closedLongAgo(tx, fresh, COMES_BACK_DAYS - 1);
    await suspendPerson(avery, { reason: "MESSAGES", userId: suspended });
    await tx.user.update({ data: { suspendedAt: new Date(Date.now() - 90 * 86_400_000) }, where: { id: suspended } });
    await eraseClosed(Date.now() + 20_000);
    expect(await Promise.all([old, fresh, suspended].map(async (id) => (await account(tx, id)).erasedAt !== null))).toEqual([true, false, false]);
  }));
});

describe("the file with one's own data", () => {
  it("has what somebody wrote and sent, and nothing of the other side but a short name", () => undone(async (tx) => {
    const { buyerId, conversationId, profileId, sellerId } = await sentLetter(tx);
    await write(tx, conversationId, sellerId, "The roof is new");
    await write(tx, conversationId, buyerId, "We love it");
    await buyerPaper(tx, { profileId, userId: buyerId }, { status: "APPROVED" });
    await tx.sellerBuyerMark.create({ data: { buyerProfileId: profileId, note: "Seems serious", sellerId } });
    const data = await myData(buyerId);
    const text = JSON.stringify(data);
    for (const mine of ["We love it", "Maya Rivera", `${buyerId}@test.invalid`, "Nora E."]) expect(text).toContain(mine);
    for (const theirs of ["The roof is new", "Nora Ellison", sellerId, `${sellerId}@test.invalid`, "Seems serious"]) expect(text).not.toContain(theirs);
    expect(data.letters).toHaveLength(1);
    expect(data.buyerProfile?.documents).toHaveLength(1);
    expect(JSON.stringify(await myData(sellerId))).toContain("Seems serious");
  }));
});
