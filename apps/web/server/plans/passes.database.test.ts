import { PLANS, type PaidPlan } from "@liber/validators";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inTransaction, type Tx } from "../core/db";
import { refuseWhenListFull } from "../homes/add";
import { continueCheck, currentCheck } from "../identity/check";
import { invitesLeft } from "../invites/limits";
import { buyer, home, invite, person, refusal, seller, undone, waitingDeal } from "../test/database";
import { jobs } from "./jobs";
import { buyPass, heardOfPass, limitsOf, monthsLater, planOf, takePass } from "./passes";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

/** Stripe, as far as we ask it: every page it has made. */
let pages: Map<string, Record<string, unknown>>;
beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
  vi.stubEnv("SITE_URL", "https://liber.example");
  pages = new Map();
  vi.stubGlobal("fetch", async (address: string, { body, method }: RequestInit) => {
    const id = new URL(address).pathname.split("/")[4];
    if (method !== "POST" || id) return Response.json(pages.get(id!) ?? {});
    const fields = body as URLSearchParams;
    const page = {
      amount_total: Number(fields.get("line_items[0][price_data][unit_amount]")), id: `cs_${crypto.randomUUID()}`, metadata: { plan: fields.get("metadata[plan]"), user: fields.get("metadata[user]") },
      payment_intent: null, payment_status: "unpaid", status: "open", success_url: fields.get("success_url"), url: "https://checkout.stripe.com/pay",
    };
    pages.set(page.id, page);
    return Response.json(page);
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const DAY = 86_400_000;
/** Goes to Stripe and pays there. */
async function paid(userId: string, plan: PaidPlan) {
  await buyPass(userId, plan, undefined);
  const page = [...pages.values()].at(-1)!;
  Object.assign(page, { payment_intent: `pi_${crypto.randomUUID()}`, payment_status: "paid", status: "complete" });
  return { id: page.id as string, intent: page.payment_intent as string };
}
const heard = (id: string) => heardOfPass({ data: { object: { id, metadata: { plan: "PLUS" } } }, type: "checkout.session.completed" });
const refunded = (payment_intent: string, refunded = true) => heardOfPass({ data: { object: { payment_intent, refunded } }, type: "charge.refunded" });
const passes = (tx: Tx, userId: string) => tx.sellerPass.findMany({ orderBy: { startsAt: "asc" }, where: { refundedAt: null, userId } });
const daysUntil = (date: Date | null) => Math.round((date!.getTime() - Date.now()) / DAY);

describe("a pass", () => {
  it("is one for each payment, whoever tells us of it first, and says so once", () => undone(async (tx) => {
    const nora = await seller(tx);
    expect(await planOf(tx, nora)).toEqual({ plan: "FREE", until: null });
    const { id } = await paid(nora, "PLUS");
    expect(pages.get(id)).toMatchObject({ amount_total: 4_900, success_url: "https://liber.example/pricing?paid={CHECKOUT_SESSION_ID}" });
    const taken = await takePass(id, nora);
    expect(taken).toMatchObject({ plan: "PLUS" });
    await heard(id);
    expect(await takePass(id, nora)).toEqual(taken);
    expect(await passes(tx, nora)).toMatchObject([{ amountCents: 4_900, plan: "PLUS" }]);
    expect(await planOf(tx, nora)).toEqual({ plan: "PLUS", until: monthsLater((await passes(tx, nora))[0]!.startsAt, 3) });
    expect(await tx.notification.count({ where: { type: "PASS_STARTED", userId: nora } })).toBe(1);
  }));

  it("is nothing before it is paid, for somebody else, or from a page that sold something else", () => undone(async (tx) => {
    const [nora, theo] = [await seller(tx), await seller(tx)];
    await buyPass(nora, "PRO", "/seller/homes");
    const open = [...pages.keys()][0]!;
    expect(await takePass(open, nora)).toBeNull();
    const { id } = await paid(nora, "PRO");
    expect(await takePass(id, theo)).toBeNull();
    Object.assign(pages.get(id)!, { metadata: { check: "x" } });
    expect(await takePass(id)).toBeNull();
    expect(await passes(tx, nora)).toEqual([]);
  }));

  it("goes on after the one before, and a smaller one waits while a bigger one runs", () => undone(async (tx) => {
    const nora = await seller(tx);
    for (let times = 0; times < 2; times += 1) await heard((await paid(nora, "PLUS")).id);
    const [first, second] = await passes(tx, nora);
    expect(second!.startsAt).toEqual(first!.endsAt);
    const pro = await paid(nora, "PRO");
    await heard(pro.id);
    expect(await planOf(tx, nora)).toMatchObject({ plan: "PRO" });
    const after = await passes(tx, nora);
    expect(after.map(({ plan }) => plan)).toEqual(["PRO", "PLUS", "PLUS"]);
    // Nothing of the six months of Plus is lost.
    expect(Math.abs(after[2]!.endsAt.getTime() - second!.endsAt.getTime() - (after[0]!.endsAt.getTime() - after[0]!.startsAt.getTime()))).toBeLessThan(1_000);
    // The money goes back, and so does everything else. Part of it changes nothing.
    await refunded(pro.intent, false);
    expect(await planOf(tx, nora)).toMatchObject({ plan: "PRO" });
    for (let times = 0; times < 2; times += 1) await refunded(pro.intent);
    expect((await passes(tx, nora)).map(({ endsAt, plan }) => [plan, daysUntil(endsAt)])).toEqual([["PLUS", daysUntil(first!.endsAt)], ["PLUS", daysUntil(second!.endsAt)]]);
    expect(await planOf(tx, nora)).toMatchObject({ plan: "PLUS" });
    expect(await takePass(pro.id, nora)).toBeNull();
  }));

  it("that is refunded after a while leaves the smaller one all the time it had left", () => undone(async (tx) => {
    const nora = await seller(tx);
    await heard((await paid(nora, "PLUS")).id);
    const pro = await paid(nora, "PRO");
    await heard(pro.id);
    // A hundred days later.
    await tx.$executeRaw`UPDATE public."SellerPass" SET "startsAt" = "startsAt" - interval '100 days', "endsAt" = "endsAt" - interval '100 days' WHERE "userId" = ${nora}::uuid`;
    await refunded(pro.intent);
    const { plan, until } = await planOf(tx, nora);
    expect(plan).toBe("PLUS");
    expect(daysUntil(until!)).toBeGreaterThanOrEqual(88);
    // One that is over takes nothing back.
    const next = await paid(nora, "PRO");
    await heard(next.id);
    await tx.sellerPass.updateMany({ data: { endsAt: new Date(Date.now() - DAY), startsAt: new Date(Date.now() - 2 * DAY) }, where: { plan: "PRO", refundedAt: null, userId: nora } });
    const before = await passes(tx, nora);
    await refunded(next.intent);
    expect((await passes(tx, nora))).toEqual(before.filter((pass) => pass.plan === "PLUS"));
  }));

  it("ends when the bank takes the money back", () => undone(async (tx) => {
    const nora = await seller(tx);
    const { id, intent } = await paid(nora, "PRO");
    await heard(id);
    await heardOfPass({ data: { object: { payment_intent: intent } }, type: "charge.dispute.created" });
    expect(await planOf(tx, nora)).toEqual({ plan: "FREE", until: null });
  }));

  it("bought with a test card counts no longer once real cards are taken", () => undone(async (tx) => {
    const nora = await seller(tx);
    await heard((await paid(nora, "PRO")).id);
    vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "live", "placeholder"].join("_"));
    expect(await planOf(tx, nora)).toEqual({ plan: "FREE", until: null });
  }));

  it("reminds its owner once, a week before nothing more follows", () => undone(async (tx) => {
    const nora = await seller(tx);
    for (let times = 0; times < 2; times += 1) await heard((await paid(nora, "PLUS")).id);
    const [first, second] = await passes(tx, nora);
    const run = async () => { await jobs[0]!.run({ deadline: Date.now() + 20_000, now: new Date() }); return tx.notification.count({ where: { type: "PASS_ENDING", userId: nora } }); };
    const endsIn = (id: string, days: number) => tx.sellerPass.update({ data: { endsAt: new Date(Date.now() + days * DAY), startsAt: new Date(Date.now() - DAY) }, where: { id } });
    await endsIn(first!.id, 5);
    expect(await run()).toBe(0); // the second one follows
    await endsIn(second!.id, 6);
    expect([await run(), await run()]).toEqual([1, 1]);
  }));
});

describe("what a plan has room for", () => {
  it("is asked for a new home, and one that is there stays", () => undone(async (tx) => {
    const nora = await seller(tx);
    await refuseWhenListFull(tx, nora);
    await home(tx, nora);
    expect(await refusal(tx, () => refuseWhenListFull(tx, nora))).toMatchObject({ code: "PLAN_LIMIT", message: "Your plan has room for 1 home. Archive one, or get more room." });
    const { id, intent } = await paid(nora, "PLUS");
    await heard(id);
    for (let count = 1; count < PLANS.PLUS.homes; count += 1) { await refuseWhenListFull(tx, nora); await home(tx, nora); }
    expect(await refusal(tx, () => refuseWhenListFull(tx, nora))).toMatchObject({ code: "PLAN_LIMIT" });
    await refunded(intent);
    expect(await tx.sellerProperty.count({ where: { archivedAt: null, ownerUserId: nora } })).toBe(3);
  }));

  it("counts the invites of thirty days, but not one that nobody has answered", () => undone(async (tx) => {
    const { inviteId, sellerId } = await waitingDeal(tx);
    expect(await invitesLeft(sellerId)).toEqual({ days: 30, left: 2, most: 3, nextAt: null });
    await tx.invite.update({ data: { sentAt: new Date(Date.now() - 31 * DAY) }, where: { id: inviteId } });
    expect(await invitesLeft(sellerId)).toMatchObject({ left: 3 });
    await tx.invite.update({ data: { sentAt: new Date(Date.now() - 5 * DAY) }, where: { id: inviteId } });
    expect(await invitesLeft(sellerId)).toMatchObject({ left: 2 });
    await tx.invite.update({ data: { endedAt: new Date(), endReason: "EXPIRED" }, where: { id: inviteId } });
    expect(await invitesLeft(sellerId)).toMatchObject({ left: 3 });
    await heard((await paid(sellerId, "PRO")).id);
    // A day has its own limit, for everybody.
    expect(await invitesLeft(sellerId)).toMatchObject({ days: 1, left: 25 });
  }));

  it("says when the first one comes back: when it runs out unanswered, and not after thirty days", () => undone(async (tx) => {
    const { inviteId, propertyId, sellerId } = await waitingDeal(tx);
    for (const hours of [30, 48]) await invite(tx, { hours, profileId: (await buyer(tx)).profileId, propertyId, sellerId });
    await tx.invite.update({ data: { acceptedAt: new Date() }, where: { id: inviteId } });
    const { left, nextAt } = await invitesLeft(sellerId);
    expect([left, Math.round((Date.parse(nextAt!) - Date.now()) / 3_600_000)]).toEqual([0, 30]);
  }));

  it("is not asked for where nobody can pay", () => undone(async (tx) => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    const nora = await seller(tx);
    expect(await limitsOf(tx, nora)).toEqual({ homes: 50, invites: null });
    expect(await refusal(tx, () => buyPass(nora, "PLUS", undefined))).toMatchObject({ code: "NOT_FOUND" });
  }));
});

it("the ID check comes with a pass, also when it has been opened to pay for already", () => undone(async (tx) => {
  const nora = await person(tx, ["SELLER"]);
  expect(await continueCheck(nora, undefined)).toBe("https://checkout.stripe.com/pay");
  const { id } = await paid(nora, "PLUS");
  await inTransaction(() => heard(id));
  await continueCheck(nora, undefined);
  expect((await currentCheck(nora)).check).toMatchObject({ status: "PAID" });
  expect(await tx.identityCheck.findMany({ select: { amountCents: true }, where: { userId: nora } })).toEqual([{ amountCents: 0 }]);
}));

it("months end on the last day of a shorter one", () => {
  expect([monthsLater(new Date("2026-11-30T10:00:00Z"), 3), monthsLater(new Date("2027-01-15T10:00:00Z"), 6)].map((at) => at.toISOString())).toEqual(["2027-02-28T10:00:00.000Z", "2027-07-15T10:00:00.000Z"]);
});
