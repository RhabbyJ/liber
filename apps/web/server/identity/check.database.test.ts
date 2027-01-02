import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publish } from "../buyer/actions";
import type { Tx } from "../core/db";
import { sendInvite } from "../invites/send";
import { as, buyer, form, home, person, refusal, seller, undone } from "../test/database";
import { takeName } from "./actions";
import { anotherId, canBeginAnew, checkByHand, continueCheck, currentCheck, endTestBadges, heardFromStripe, remindPaid, requireIdentity } from "./check";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

/** Stripe, as far as we ask it. */
let checkout: Record<string, unknown>;
let verification: Record<string, unknown>;
let made: string[];
let expired: string[];
let redacted: string[];
/** What a payment was for, when it was for a plan. */
let bill: { created: number; subscription: string } | null;
beforeEach(() => {
  bill = null;
  vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
  vi.stubEnv("SITE_URL", "https://liber.example");
  checkout = { amount_total: 1_900, payment_intent: null, payment_status: "unpaid", status: "open", url: "https://checkout.stripe.com/pay" };
  verification = { last_error: null, status: "requires_input", url: "https://verify.stripe.com/start", verified_outputs: null };
  [expired, made, redacted] = [[], [], []];
  vi.stubGlobal("fetch", async (address: string, { method }: RequestInit) => {
    const { pathname, searchParams } = new URL(address);
    if (pathname.endsWith("/prices")) return Response.json(method === "GET" ? { data: [] } : { id: "price_check" });
    if (pathname.includes("/payment_intents/")) return Response.json({ invoice: bill });
    if (searchParams.has("payment_intent")) return Response.json({ data: checkout.payment_intent === searchParams.get("payment_intent") ? [checkout] : [] });
    const isCheckout = pathname.includes("/checkout/");
    if (pathname.endsWith("/expire")) expired.push(pathname.split("/").at(-2)!);
    if (pathname.endsWith("/redact")) redacted.push(pathname.split("/").at(-2)!);
    if (method === "POST" && !/\/(expire|redact)$/.test(pathname)) {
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

  it("lets somebody who took the wrong ID show another one, without paying again", () => undone(async (tx) => {
    const { userId } = await draft(tx);
    expect(await verified(userId, "JOHANNA", "WHITLOCK")).toBe("OTHER_NAME");
    const first = verification.id;
    Object.assign(verification, { status: "requires_input", url: "https://verify.stripe.com/again", verified_outputs: null });
    expect(await anotherId(userId)).toBe("https://verify.stripe.com/again");
    expect(verification.id).not.toBe(first);
    expect((await currentCheck(userId)).check).toMatchObject({ nameOnId: null, status: "PAID" });
    expect(await tx.notification.count({ where: { type: "ID_OTHER_NAME", userId } })).toBe(0);
    accept("Maya", "Rivera");
    expect(await stateOf(userId)).toBe("VERIFIED");
    expect(made).toEqual(["checkout", "verification", "verification"]);
    // There is nothing to do again once it fits.
    expect(await anotherId(userId)).toBeNull();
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

  it("counts no longer once all of its money is given back, and neither does its badge", () => undone(async (tx) => {
    const { profileId, userId } = await draft(tx);
    expect(await verified(userId)).toBe("VERIFIED");
    const refund = (refunded: boolean) => heardFromStripe({ data: { object: { payment_intent: checkout.payment_intent, refunded } }, type: "charge.refunded" });
    await refund(false); // only a part of it
    expect(await badges(tx, profileId)).toMatchObject([{ badgeType: "VERIFIED_IDENTITY", status: "ACTIVE" }]);
    await refund(true);
    await refund(true); // Stripe tells it twice
    expect(await stateOf(userId)).toBe("REFUNDED");
    expect(await badges(tx, profileId)).toMatchObject([{ badgeType: "VERIFIED_IDENTITY", status: "REVOKED" }]);
    const told = await tx.notification.findMany({ select: { type: true }, where: { type: { startsWith: "ID_" }, userId } });
    expect(told).toEqual([{ type: "ID_CHECK_REFUNDED" }]);
    expect(await refusal(tx, () => requireIdentity(tx, userId, "First your ID."))).toMatchObject({ code: "ID_CHECK" });
  }));

  it("counts no longer once a bank takes the money back, also when it came with a plan that was paid that way", () => undone(async (tx) => {
    const disputed = (payment_intent: unknown) => heardFromStripe({ data: { object: { payment_intent } }, type: "charge.dispute.created" });
    const maya = await draft(tx);
    await verified(maya.userId);
    await disputed(checkout.payment_intent);
    expect(await stateOf(maya.userId)).toBe("REFUNDED");

    const ben = await draft(tx, "Ben Okafor");
    await tx.sellerSubscription.create({
      data: { createdAt: new Date(), customerId: "cus_ben", id: "sub_ben", isLive: false, plan: "PLUS", readAt: new Date(), renews: true, status: "ACTIVE", until: new Date(Date.now() + 1e9), userId: ben.userId },
    });
    bill = { created: 1, subscription: "sub_ben" };
    verification = { last_error: null, status: "requires_input", url: "https://verify.stripe.com/start", verified_outputs: null };
    await go(ben.userId);
    accept("BEN", "OKAFOR");
    expect(await stateOf(ben.userId)).toBe("VERIFIED");
    // A refund that we give for the plan leaves the check alone.
    await heardFromStripe({ data: { object: { payment_intent: "pi_plan", refunded: true } }, type: "charge.refunded" });
    expect(await stateOf(ben.userId)).toBe("VERIFIED");
    await disputed("pi_plan");
    expect(await stateOf(ben.userId)).toBe("REFUNDED");
    expect((await badges(tx, ben.profileId)).map(({ status }) => status)).toEqual(["REVOKED"]);
  }));

  it("is given back also when we hear of the refund before the payment", () => undone(async (tx) => {
    const { userId } = await draft(tx);
    await go(userId);
    pay();
    const { id } = await tx.identityCheck.findFirstOrThrow({ where: { userId } });
    Object.assign(checkout, { metadata: { check: id } });
    await heardFromStripe({ data: { object: { payment_intent: checkout.payment_intent, refunded: true } }, type: "charge.refunded" });
    expect(await stateOf(userId)).toBe("REFUNDED");
  }));

  it("asks Stripe anew when it keeps repeating a fault of its own", () => undone(async (tx) => {
    const { userId } = await draft(tx);
    const keys: (string | undefined)[] = [];
    vi.stubGlobal("fetch", async (address: string, { headers, method }: { headers: Record<string, string>; method: string }) => {
      if (address.includes("/prices")) return Response.json({ data: [{ id: "price_check" }] });
      if (method === "POST") keys.push(headers["Idempotency-Key"]);
      return keys.length < 2 ? Response.json({ error: { type: "api_error" } }, { headers: { "Idempotent-Replayed": "true" }, status: 500 }) : Response.json({ ...checkout, id: "cs_new" });
    });
    expect(await go(userId)).toBe("https://checkout.stripe.com/pay");
    expect(new Set(keys).size).toBe(2);
  }));

  it("leaves the badge of a newer check when an older one is refunded", () => undone(async (tx) => {
    const { profileId, userId } = await draft(tx);
    await verified(userId);
    const { payment_intent } = checkout;
    await tx.identityCheck.updateMany({ data: { createdAt: new Date(Date.now() - 360 * 86_400_000), expiresAt: new Date(Date.now() + 86_400_000) }, where: { userId } });
    await tx.buyerBadge.updateMany({ data: { expiresAt: new Date(Date.now() + 86_400_000) }, where: { buyerProfileId: profileId } });
    Object.assign(checkout, { payment_status: "unpaid", status: "open", url: "https://checkout.stripe.com/again" });
    expect(await verified(userId)).toBe("VERIFIED");
    await heardFromStripe({ data: { object: { payment_intent, refunded: true } }, type: "charge.refunded" });
    expect(await stateOf(userId)).toBe("VERIFIED");
    expect((await badges(tx, profileId)).filter(({ status }) => status === "ACTIVE")).toHaveLength(1);
  }));

  it("shows the last known state while Stripe can't be reached, and takes nobody's money then", () => undone(async (tx) => {
    const { userId } = await draft(tx);
    await go(userId);
    vi.stubGlobal("fetch", async () => { throw new Error("down"); });
    expect(await currentCheck(userId)).toMatchObject({ check: { status: "UNPAID" }, isStale: true });
    expect(await refusal(tx, () => go(userId))).toMatchObject({ code: "UNAVAILABLE" });
  }));
});

describe("an ID that an admin looks at instead", () => {
  it("counts like Stripe's answer, costs nothing, and what Stripe had of it is deleted", () => undone(async (tx) => {
    const { profileId, userId } = await draft(tx);
    const boss = await person(tx, ["ADMIN"], "Avery Quinn");
    await go(userId);
    pay();
    await go(userId); // showed something at Stripe, and then did not want to take the selfie
    expect(await refusal(tx, () => checkByHand(boss, userId, "Johanna Whitlock"))).toMatchObject({ code: "INVALID", errors: { name: expect.stringContaining("Maya Rivera") } });
    expect(await refusal(tx, () => checkByHand(userId, userId, "Maya Rivera"))).toMatchObject({ code: "INVALID" });
    await checkByHand(boss, userId, "Maya Elena Rivera");
    expect(redacted).toEqual([verification.id]);
    expect((await currentCheck(userId)).check).toMatchObject({ nameOnId: "Maya Elena Rivera", status: "VERIFIED", verificationSessionId: null });
    expect(await badges(tx, profileId)).toEqual([{ badgeType: "VERIFIED_IDENTITY", source: "LiberDoor", status: "ACTIVE" }]);
    expect(await tx.notification.count({ where: { type: "ID_VERIFIED", userId } })).toBe(1);
    expect(await tx.adminAuditLog.count({ where: { action: "identity.checked", actorUserId: boss, targetId: userId } })).toBe(1);
    expect(await refusal(tx, () => checkByHand(boss, userId, "Maya Rivera"))).toMatchObject({ code: "CONFLICT" });
  }));

  it("doesn't count any more once the real keys are there, if it was given before", () => undone(async (tx) => {
    const boss = await person(tx, ["ADMIN"], "Avery Quinn");
    const [before, after] = [await draft(tx), await draft(tx, "Theo Park")];
    await checkByHand(boss, before.userId, "Maya Rivera");
    vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "live", "x"].join("_"));
    await checkByHand(boss, after.userId, "Theo Park");
    await endTestBadges();
    expect((await badges(tx, before.profileId)).map(({ status }) => status)).toEqual(["REVOKED"]);
    expect((await badges(tx, after.profileId)).map(({ status }) => status)).toEqual(["ACTIVE"]);
  }));

  it("needs no payment before, and closes a page that was open for one", () => undone(async (tx) => {
    const boss = await person(tx, ["ADMIN"], "Avery Quinn");
    const nora = await seller(tx, "Nora Ellison");
    await checkByHand(boss, nora, "Nora Ellison");
    expect(made).toEqual([]);
    await requireIdentity(tx, nora, "First your ID.");
    const { userId } = await draft(tx);
    await go(userId);
    await checkByHand(boss, userId, "Maya Rivera");
    expect(expired).toEqual([checkout.id]);
    expect(await tx.identityCheck.findMany({ select: { amountCents: true, status: true }, where: { userId } })).toEqual([{ amountCents: 0, status: "VERIFIED" }]);
  }));
});

describe("who is reminded of it", () => {
  const remind = () => remindPaid(Date.now() + 20_000);
  const told = async (tx: Tx, userId: string) => (await tx.notification.findMany({ select: { type: true }, where: { type: { startsWith: "ID_" }, userId } })).map(({ type }) => type);
  const paidFor = (tx: Tx, userId: string, hours: number) => tx.identityCheck.updateMany({ data: { paidAt: new Date(Date.now() - hours * 3_600_000) }, where: { userId } });

  it("whoever has paid and gone away, once, and by mail a day after they paid", () => undone(async (tx) => {
    const { userId } = await draft(tx);
    await go(userId);
    pay();
    await stateOf(userId);
    await remind();
    expect(await told(tx, userId)).toEqual([]);
    await paidFor(tx, userId, 2);
    await remind();
    await remind();
    expect(await told(tx, userId)).toEqual(["ID_CHECK_PAID"]);
    const [mail, ...more] = await tx.$queryRaw<{ hours: number }[]>`
      SELECT round(extract(epoch FROM "nextAttemptAt" - timezone('utc', now())) / 3600)::integer AS hours FROM public."EmailOutbox" WHERE kind = 'ID_CHECK_WAITS' AND "userId" = ${userId}::uuid`;
    expect([mail, more]).toEqual([{ hours: 22 }, []]);
    accept("MAYA", "RIVERA");
    await go(userId);
    expect(await stateOf(userId)).toBe("VERIFIED");
    expect(await told(tx, userId)).toEqual(["ID_VERIFIED"]);
  }));

  it("nobody who has shown the ID, or paid weeks ago", () => undone(async (tx) => {
    const [done, away] = [await draft(tx), await draft(tx)];
    await verified(done.userId);
    await go(away.userId);
    Object.assign(checkout, { payment_status: "unpaid", status: "open" });
    pay();
    await stateOf(away.userId);
    await paidFor(tx, done.userId, 2);
    await paidFor(tx, away.userId, 8 * 24);
    await remind();
    expect([await told(tx, done.userId), await told(tx, away.userId)]).toEqual([["ID_VERIFIED"], []]);
  }));

  it("another name is not a check that failed, and is forgotten once it fits", () => undone(async (tx) => {
    const { userId } = await draft(tx, "May R");
    await verified(userId);
    expect(await told(tx, userId)).toEqual(["ID_OTHER_NAME"]);
    await tx.notification.updateMany({ data: { readAt: new Date() }, where: { userId } });
    await as(userId, () => takeName(null, form({})));
    expect(await told(tx, userId)).toEqual(["ID_VERIFIED"]);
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
