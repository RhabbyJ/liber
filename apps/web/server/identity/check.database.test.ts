import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publish } from "../buyer/actions";
import type { Tx } from "../core/db";
import { sendInvite } from "../invites/send";
import { as, buyer, form, home, refusal, seller, undone } from "../test/database";
import { takeName } from "./actions";
import { canBeginAnew, continueCheck, currentCheck, heardFromStripe } from "./check";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

/** Stripe, as far as we ask it. */
let checkout: Record<string, unknown>;
let verification: Record<string, unknown>;
let made: string[];
beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
  vi.stubEnv("SITE_URL", "https://liber.example");
  checkout = { amount_total: 1_900, payment_intent: null, payment_status: "unpaid", status: "open", url: "https://checkout.stripe.com/pay" };
  verification = { last_error: null, status: "requires_input", url: "https://verify.stripe.com/start", verified_outputs: null };
  made = [];
  vi.stubGlobal("fetch", async (address: string, { method }: RequestInit) => {
    const { pathname } = new URL(address);
    const isCheckout = pathname.includes("/checkout/");
    if (method === "POST" && !pathname.endsWith("/expire")) {
      const id = `${isCheckout ? "cs" : "vs"}_${crypto.randomUUID()}`;
      made.push(isCheckout ? "checkout" : "verification");
      Object.assign(isCheckout ? checkout : verification, { id });
    }
    return Response.json(isCheckout ? checkout : verification);
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const draft = (tx: Tx, name?: string) => buyer(tx, name, { publishedAt: null, status: "DRAFT" } as never);
const go = (userId: string) => continueCheck(userId, undefined);
const stateOf = async (userId: string) => (await currentCheck(userId)).check?.status;
const pay = () => Object.assign(checkout, { payment_intent: `pi_${crypto.randomUUID()}`, payment_status: "paid", status: "complete", url: null });
const accept = (first: string, last: string) => Object.assign(verification, { last_error: null, status: "verified", url: null, verified_outputs: { first_name: first, last_name: last } });
async function verified(userId: string, first = "MAYA", last = "RIVERA") {
  await go(userId);
  pay();
  await go(userId);
  accept(first, last);
  return stateOf(userId);
}
const badges = (tx: Tx, buyerProfileId: string) => tx.buyerBadge.findMany({ select: { badgeType: true, source: true, status: true }, where: { buyerProfileId } });

describe("an ID check", () => {
  it("is paid first, then done, and gives the badge once", () => undone(async (tx) => {
    const { profileId, userId } = await draft(tx);
    expect(await go(userId)).toBe("https://checkout.stripe.com/pay");
    // Pressed again it is the same page, not a second payment.
    expect(await go(userId)).toBe("https://checkout.stripe.com/pay");
    expect(await stateOf(userId)).toBe("UNPAID");
    pay();
    expect(await stateOf(userId)).toBe("PAID");
    expect(await go(userId)).toBe("https://verify.stripe.com/start");
    accept("MAYA ELENA", "RIVERA");
    expect(await stateOf(userId)).toBe("VERIFIED");
    expect(await stateOf(userId)).toBe("VERIFIED");
    expect(made).toEqual(["checkout", "verification"]);
    expect(await badges(tx, profileId)).toEqual([{ badgeType: "VERIFIED_IDENTITY", source: "Stripe Identity", status: "ACTIVE" }]);
    expect(await tx.notification.count({ where: { type: "ID_VERIFIED", userId } })).toBe(1);
    // An admin ends it, and it stays ended.
    await tx.buyerBadge.updateMany({ data: { endedAt: new Date(), status: "REVOKED" }, where: { buyerProfileId: profileId } });
    expect(await as(userId, () => publish(null, form({})))).toMatchObject({ ok: true });
    expect((await badges(tx, profileId)).map(({ status }) => status)).toEqual(["REVOKED"]);
    // Nobody pays for something that still counts.
    expect(await go(userId)).toBeNull();
  }));

  it("can be tried again without paying again", () => undone(async (tx) => {
    const { userId } = await draft(tx);
    await go(userId);
    pay();
    await go(userId);
    Object.assign(verification, { last_error: { code: "document_expired" }, status: "requires_input" });
    expect((await currentCheck(userId)).check).toMatchObject({ problem: "document_expired", status: "FAILED" });
    expect(await go(userId)).toBe("https://verify.stripe.com/start");
    Object.assign(verification, { last_error: null, status: "processing", url: null });
    expect(await stateOf(userId)).toBe("PROCESSING");
    accept("Maya", "Rivera");
    expect(await stateOf(userId)).toBe("VERIFIED");
    expect(made).toEqual(["checkout", "verification"]);
  }));

  it("is not theirs when the ID has another name, until the account has it too", () => undone(async (tx) => {
    const { profileId, userId } = await draft(tx, "May R");
    expect(await verified(userId, "MAYA ELENA", "O'NEIL-RIVERA")).toBe("OTHER_NAME");
    expect(await badges(tx, profileId)).toEqual([]);
    expect(await as(userId, () => takeName(null, form({})))).toMatchObject({ ok: true });
    expect(await tx.user.findUniqueOrThrow({ select: { name: true }, where: { id: userId } })).toEqual({ name: "Maya Elena O'Neil-Rivera" });
    expect(await stateOf(userId)).toBe("VERIFIED");
    expect(await badges(tx, profileId)).toHaveLength(1);
  }));

  it("never renames somebody whose papers were looked at under the other name", () => undone(async (tx) => {
    const { profileId, userId } = await draft(tx, "Nora Ellison");
    await tx.verificationDocument.create({ data: {
      buyerProfileId: profileId, documentType: "VERIFIED_FUNDS", fileSizeBytes: 1, mimeType: "application/pdf", originalFilename: "a.pdf", reviewStatus: "PENDING", storagePath: crypto.randomUUID(), uploadedByUserId: userId, userId,
    } as never });
    expect(await verified(userId)).toBe("OTHER_NAME");
    expect(await as(userId, () => takeName(null, form({})))).toMatchObject({ code: "CONFLICT", ok: false });
    expect(await stateOf(userId)).toBe("OTHER_NAME");
  }));

  it("follows what Stripe tells, in any order and more than once", () => undone(async (tx) => {
    const { userId } = await draft(tx);
    await go(userId);
    const { id } = await tx.identityCheck.findFirstOrThrow({ where: { userId } });
    const completed = { data: { object: { client_reference_id: id, id: checkout.id } }, type: "checkout.session.completed" };
    // What the message claims does not count, only what Stripe answers.
    await heardFromStripe(completed);
    expect(await tx.identityCheck.findUniqueOrThrow({ select: { status: true }, where: { id } })).toEqual({ status: "UNPAID" });
    const { payment_intent } = pay();
    await heardFromStripe(completed);
    await heardFromStripe(completed);
    expect(await tx.identityCheck.findUniqueOrThrow({ select: { status: true }, where: { id } })).toEqual({ status: "PAID" });
    await heardFromStripe({ data: { object: { payment_intent, refunded: true } }, type: "charge.refunded" });
    expect(await stateOf(userId)).toBe("REFUNDED");
    // From there it begins anew.
    Object.assign(checkout, { payment_status: "unpaid", status: "open", url: "https://checkout.stripe.com/again" });
    expect(await go(userId)).toBe("https://checkout.stripe.com/again");
    for (const type of ["identity.verification_session.verified", "customer.created", undefined]) await heardFromStripe({ data: { object: { id: "unknown" } }, type });
  }));

  it("shows the last known state while Stripe can't be reached, and takes nobody's money then", () => undone(async (tx) => {
    const { userId } = await draft(tx);
    await go(userId);
    vi.stubGlobal("fetch", async () => { throw new Error("down"); });
    expect(await currentCheck(userId)).toMatchObject({ check: { status: "UNPAID" }, isStale: true });
    expect(await refusal(tx, () => go(userId))).toMatchObject({ code: "UNAVAILABLE" });
  }));
});

it("can be renewed two weeks before it ends, and the badge goes on", () => undone(async (tx) => {
  const { profileId, userId } = await draft(tx);
  await verified(userId);
  expect(canBeginAnew((await currentCheck(userId)).check!)).toBe(false);
  await tx.identityCheck.updateMany({ data: { createdAt: new Date(Date.now() - 86_400_000), expiresAt: new Date(Date.now() + 13 * 86_400_000) }, where: { userId } });
  expect(canBeginAnew((await currentCheck(userId)).check!)).toBe(true);
  Object.assign(checkout, { payment_intent: null, payment_status: "unpaid", status: "open", url: "https://checkout.stripe.com/again" });
  Object.assign(verification, { status: "requires_input", url: "https://verify.stripe.com/again", verified_outputs: null });
  expect(await go(userId)).toBe("https://checkout.stripe.com/again");
  expect((await badges(tx, profileId)).map(({ status }) => status)).toEqual(["ACTIVE"]);
  expect(await verified(userId)).toBe("VERIFIED");
  expect((await badges(tx, profileId)).map(({ status }) => status).sort()).toEqual(["ACTIVE", "REVOKED"]);
}));

describe("who needs one", () => {
  it("is a buyer before the first time online, not one who was there already", () => undone(async (tx) => {
    const { profileId, userId } = await draft(tx);
    expect(await as(userId, () => publish(null, form({})))).toMatchObject({ code: "ID_CHECK", ok: false });
    await tx.buyerProfile.update({ data: { publishedAt: new Date(), status: "PAUSED" }, where: { id: profileId } });
    expect(await as(userId, () => publish(null, form({})))).toMatchObject({ ok: true });
  }));

  it("is a seller before an invite", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const [{ profileId }, homeId] = [await buyer(tx), await home(tx, sellerId)];
    const send = () => sendInvite(sellerId, { buyerProfileId: profileId, homeId, opening: "SELLER_MORE_DETAILS" } as Parameters<typeof sendInvite>[1]);
    expect(await refusal(tx, send)).toMatchObject({ code: "ID_CHECK" });
    expect(await verified(sellerId, "NORA", "ELLISON")).toBe("VERIFIED");
    expect(await send()).toMatchObject({ name: "Maya" });
  }));

  it("is nobody while the keys are missing", () => undone(async (tx) => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    const { userId } = await draft(tx);
    expect(await as(userId, () => publish(null, form({})))).toMatchObject({ ok: true });
  }));
});
