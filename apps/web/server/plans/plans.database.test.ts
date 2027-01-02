import { INVITES_PER_DAY, PLANS, type PaidPlan } from "@liber/validators";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inTransaction, type Tx } from "../core/db";
import { reportError } from "../core/report";
import { listFull, refuseWhenListFull } from "../homes/add";
import { continueCheck, currentCheck } from "../identity/check";
import { invitesLeft } from "../invites/limits";
import type { Subscription } from "../payments/stripe";
import { buyer, home, invite, person, refusal, seller, undone, waitingDeal } from "../test/database";
import { jobs } from "./jobs";
import { askAgain, heardOfPlan, limitsOf, planOf, planPage, planText, takePlan } from "./plans";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

const DAY = 86_400_000;
const seconds = (days = 0) => Math.floor((Date.now() + days * DAY) / 1_000);
const FREE = { isUnpaid: false, plan: "FREE", renews: false, until: null };

/** Stripe, as far as we ask it: what it keeps, and what it was asked for last at each address. */
let kept: { bills: Map<string, { created: number; subscription: string }>; checkouts: Map<string, Record<string, unknown>>; portals: { id: string; metadata: object }[]; prices: Subscription["items"]["data"][0]["price"][]; subscriptions: Map<string, Subscription> };
let asked: Record<string, Record<string, string>>;
let deletedCustomers: Set<string>;
beforeEach(() => {
  deletedCustomers = new Set();
  vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
  vi.stubEnv("SITE_URL", "https://liber.example");
  vi.mocked(reportError).mockClear();
  kept = { bills: new Map(), checkouts: new Map(), portals: [], prices: [], subscriptions: new Map() };
  asked = {};
  vi.stubGlobal("fetch", async (address: string, { body, method }: RequestInit) => {
    const { pathname, searchParams } = new URL(address);
    const [kind, id] = pathname.slice("/v1/".length).replace("checkout/", "").replace("billing_portal/", "portal_").split("/") as [string, string?];
    const fields = Object.fromEntries((body as URLSearchParams | undefined) ?? []);
    if (method === "POST") asked[kind] = fields;
    if (kind === "prices" && method === "GET") return Response.json({ data: kept.prices.filter(({ lookup_key }) => searchParams.getAll("lookup_keys[]").includes(lookup_key!)) });
    if (kind === "prices") {
      const price = { id: `price_${crypto.randomUUID()}`, lookup_key: fields.lookup_key!, metadata: { plan: fields["metadata[plan]"]! }, product: `prod_${crypto.randomUUID()}` };
      kept.prices.push(price);
      return Response.json(price);
    }
    if (kind === "portal_configurations" && method === "GET") return Response.json({ data: kept.portals });
    if (kind === "portal_configurations") {
      const portal = { id: `bpc_${crypto.randomUUID()}`, metadata: { liberdoor: fields["metadata[liberdoor]"] } };
      kept.portals.push(portal);
      return Response.json(portal);
    }
    if (kind === "portal_sessions") return Response.json({ url: "https://billing.stripe.com/manage" });
    if (kind === "payment_intents") {
      return Response.json({ invoice: kept.bills.get(id!) ?? null });
    }
    if (kind === "subscriptions") {
      const subscription = kept.subscriptions.get(id!);
      if (!subscription) return Response.json({ error: { code: "resource_missing" } }, { status: 404 });
      if (method === "DELETE") subscription.status = "canceled";
      if (fields.cancel_at_period_end) subscription.cancel_at_period_end = true;
      return Response.json(subscription);
    }
    if (kind === "sessions" && !id && method === "GET") return Response.json({ data: [] });
    if (method !== "POST" || id) {
      const open = kept.checkouts.get(id!);
      if (pathname.endsWith("/expire") && open?.status !== "open") return Response.json({ error: { type: "invalid_request_error" } }, { status: 400 });
      if (pathname.endsWith("/expire")) open!.status = "expired";
      return Response.json(open ?? {});
    }
    if (kind === "sessions" && fields.customer && deletedCustomers.has(fields.customer)) return Response.json({ error: { code: "resource_missing" } }, { status: 400 });
    const page = {
      id: `cs_${crypto.randomUUID()}`, metadata: { plan: fields["metadata[plan]"], user: fields["metadata[user]"] }, payment_intent: null, payment_status: "unpaid", price: fields["line_items[0][price]"], status: "open",
      subscription: null, url: "https://checkout.stripe.com/pay",
    };
    kept.checkouts.set(page.id, page);
    return Response.json(page);
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** Goes to Stripe and pays there. */
async function paid(userId: string, plan: PaidPlan) {
  await planPage(userId, plan, undefined, { agreed: true });
  return pay([...kept.checkouts.values()].at(-1)!);
}
function pay(page: Record<string, unknown>) {
  const order = kept.subscriptions.size; // in the order they were paid for
  const now: Subscription = {
    cancel_at: null, cancel_at_period_end: false, created: seconds() + order, current_period_end: seconds(30), current_period_start: seconds(), customer: `cus_${crypto.randomUUID()}`, id: `sub_${crypto.randomUUID()}`,
    items: { data: [{ id: "si_1", price: kept.prices.find(({ id }) => id === page.price)! }] }, metadata: { user: (page.metadata as { user: string }).user }, status: "active",
  };
  kept.subscriptions.set(now.id, now);
  Object.assign(page, { payment_status: "paid", status: "complete", subscription: now.id });
  return { at: now, id: page.id as string };
}
const heard = (id: string) => heardOfPlan({ data: { object: { id, metadata: { plan: "PLUS" } } }, type: "checkout.session.completed" });
const changed = (at: Subscription, how: Partial<Subscription> = {}, type = "updated") => { Object.assign(at, how); return heardOfPlan({ data: { object: { id: at.id } }, type: `customer.subscription.${type}` }); };
const started = async (userId: string, plan: PaidPlan) => { const { at, id } = await paid(userId, plan); await heard(id); return at; };
/** The payment of a bill that was written so many days ago. */
function bill({ id }: Subscription, daysAgo = 0) {
  const payment = `pi_${crypto.randomUUID()}`;
  kept.bills.set(payment, { created: seconds(-daysAgo), subscription: id });
  return payment;
}
const refunded = (payment_intent: string, refunded = true) => heardOfPlan({ data: { object: { payment_intent, refunded } }, type: "charge.refunded" });
const run = () => jobs[0]!.run({ deadline: Date.now() + 20_000, now: new Date() });
const said = async (tx: Tx, userId: string) => (await tx.notification.findMany({ orderBy: { createdAt: "asc" }, select: { type: true }, where: { type: { startsWith: "PLAN_" }, userId } })).map(({ type }) => type);
const daysLeft = ({ until }: { until: Date | null }) => Math.round((until!.getTime() - Date.now()) / DAY);

describe("a plan", () => {
  it("starts once, whoever tells us of it first, and renews every month", () => undone(async (tx) => {
    const nora = await seller(tx);
    expect(await planOf(tx, nora)).toEqual(FREE);
    const { at, id } = await paid(nora, "PLUS");
    expect(asked.sessions).toMatchObject({ mode: "subscription", "subscription_data[metadata][user]": nora, success_url: "https://liber.example/pricing?paid={CHECKOUT_SESSION_ID}" });
    expect(asked.prices).toMatchObject({ "recurring[interval]": "month" });
    expect(kept.prices.map(({ lookup_key }) => lookup_key).sort()).toEqual(["liberdoor_plus_1900_month", "liberdoor_pro_3900_month"]);
    const taken = await takePlan(id, nora);
    expect(taken).toMatchObject({ isUnpaid: false, plan: "PLUS", renews: true });
    await Promise.all([heard(id), changed(at, {}, "created")]);
    expect(await takePlan(id, nora)).toEqual(taken);
    expect(await tx.sellerSubscription.count({ where: { userId: nora } })).toBe(1);
    expect(await said(tx, nora)).toEqual(["PLAN_STARTED"]);
    await changed(at, { current_period_end: seconds(60) });
    expect(daysLeft(await planOf(tx, nora))).toBe(60);
    expect(await said(tx, nora)).toEqual(["PLAN_STARTED"]);
  }));

  it("only begins when they have agreed that it is charged every month, and says so again in the mail", () => undone(async (tx) => {
    const nora = await seller(tx);
    expect(await refusal(tx, () => planPage(nora, "PLUS", undefined, { agreed: false }))).toMatchObject({ code: "INVALID", errors: { agreed: expect.any(String) } });
    // Their plan ended while a page was open that only offered to change it: it has no box, so they see the new page.
    expect(await planPage(nora, "PLUS", undefined, { agreed: undefined })).toBe("https://liber.example/pricing?changed=yes");
    expect(asked.sessions).toBeUndefined();
    await started(nora, "PLUS");
    expect(asked.sessions!["subscription_data[metadata][agreed]"]).toMatch(/^20\d\d-.*Z: \$19 every month until cancelled$/);
    expect(asked.sessions!["custom_text[submit][message]"]).toContain("every month until you cancel");
    const mail = await tx.emailOutbox.findFirstOrThrow({ select: { data: true }, where: { kind: "PLAN_STARTED", userId: nora } });
    expect((mail.data as { text: string }).text).toMatch(/^You pay \$19 again on .*Manage plan/);
    // A change is asked about on Stripe's own page.
    expect(await planPage(nora, "PRO", undefined, { agreed: false })).toBe("https://billing.stripe.com/manage");
  }));

  it("is brought to mind once a year, as long as it goes on", () => undone(async (tx) => {
    const [nora, theo] = [await seller(tx), await seller(tx)];
    for (const one of [nora, theo]) await started(one, "PRO");
    const mails = async () => (await tx.emailOutbox.findMany({ select: { data: true, userId: true }, where: { kind: "PLAN_YEARLY", userId: { in: [nora, theo] } } }));
    const since = (days: number) => tx.sellerSubscription.updateMany({ data: { createdAt: new Date(Date.now() - days * DAY) }, where: { userId: { in: [nora, theo] } } });
    await since(360);
    await run();
    expect(await mails()).toEqual([]);
    await since(367);
    await tx.sellerSubscription.updateMany({ data: { renews: false }, where: { userId: theo } });
    await run();
    await run();
    expect(await mails()).toEqual([{ data: expect.objectContaining({ text: expect.stringMatching(/^Pro costs \$39 every month/) }), userId: nora }]);
    await since(367 + 366);
    await run();
    expect(await mails()).toHaveLength(2);
  }));

  it("is nothing before it is paid, for somebody else, or from a page that sold something else", () => undone(async (tx) => {
    const [nora, theo] = [await seller(tx), await seller(tx)];
    await planPage(nora, "PRO", "/seller/homes", { agreed: true });
    const open = [...kept.checkouts.keys()][0]!;
    expect(await takePlan(open, nora)).toBeNull();
    const { at, id } = await paid(nora, "PRO");
    expect(await takePlan(id, theo)).toBeNull();
    kept.checkouts.get(id)!.metadata = { check: "x" };
    expect(await takePlan(id)).toBeNull();
    // The first payment did not go through, or it was sold by hand in Stripe.
    await changed(at, { status: "incomplete" });
    await changed(at, { metadata: {}, status: "active" });
    expect(await tx.sellerSubscription.count({ where: { userId: nora } })).toBe(0);
  }));

  it("that is cancelled stays until the end of the month, and can be kept after all", () => undone(async (tx) => {
    const nora = await seller(tx);
    const at = await started(nora, "PLUS");
    await changed(at, { cancel_at_period_end: true });
    expect(planText(await planOf(tx, nora))).toMatch(/^Plus, ends /);
    expect(await said(tx, nora)).toEqual(["PLAN_ENDING"]);
    // It has to go on before it can be changed, which our page offers.
    expect(await planPage(nora, "PRO", undefined, { agreed: true })).toBe("https://liber.example/pricing?");
    await changed(at, { cancel_at_period_end: false });
    expect(planText(await planOf(tx, nora))).toMatch(/^Plus, renews /);
    expect(await said(tx, nora)).toEqual(["PLAN_CHANGED"]);
    // Stripe's own page writes a date instead.
    await changed(at, { cancel_at: seconds(10) });
    expect(daysLeft(await planOf(tx, nora))).toBe(10);
    await changed(at, { status: "canceled" }, "deleted");
    expect(await planOf(tx, nora)).toEqual(FREE);
    expect(await said(tx, nora)).toContain("PLAN_ENDED");
    // Back with the same card and the same bills.
    await planPage(nora, "PRO", undefined, { agreed: true });
    expect(asked.sessions).toMatchObject({ customer: at.customer });
  }));

  it("is changed at Stripe, and never bought a second time beside the first", () => undone(async (tx) => {
    const nora = await seller(tx);
    const at = await started(nora, "PLUS");
    const pages = kept.checkouts.size;
    expect(await planPage(nora, "PRO", "/seller/homes", { agreed: true })).toBe("https://billing.stripe.com/manage");
    expect(asked.portal_sessions).toMatchObject({ customer: at.customer, "flow_data[subscription_update_confirm][items][0][price]": kept.prices.find(({ metadata }) => metadata.plan === "PRO")!.id, return_url: "https://liber.example/pricing?changed=yes&next=%2Fseller%2Fhomes" });
    await planPage(nora, undefined, undefined, { agreed: true });
    expect(asked.portal_sessions).not.toHaveProperty("flow_data[type]");
    expect([kept.checkouts.size, kept.portals.length]).toEqual([pages, 1]);
    at.items.data[0]!.price = kept.prices.find(({ metadata }) => metadata.plan === "PRO")!;
    await askAgain(nora);
    expect(await planOf(tx, nora)).toMatchObject({ plan: "PRO" });
    expect(await tx.notification.findMany({ select: { title: true }, where: { type: { startsWith: "PLAN_" }, userId: nora } })).toEqual([{ title: "Your plan is Pro" }]);
  }));

  it("paid for on two pages at once ends the older one, and tells us to give that money back", () => undone(async (tx) => {
    const nora = await seller(tx);
    await planPage(nora, "PLUS", undefined, { agreed: true });
    await planPage(nora, "PRO", undefined, { agreed: true });
    const [plus, pro] = [...kept.checkouts.values()].map(pay);
    await heard(plus!.id);
    await heard(pro!.id);
    expect([plus!.at.status, pro!.at.status]).toEqual(["canceled", "active"]);
    expect(await planOf(tx, nora)).toMatchObject({ plan: "PRO" });
    expect(reportError).toHaveBeenCalledOnce();
    expect(await said(tx, nora)).not.toContain("PLAN_ENDED");
  }));

  it("has one page to pay on at a time, and what was paid there is not sold again", () => undone(async (tx) => {
    const nora = await seller(tx);
    for (const plan of ["PLUS", "PRO"] as const) await planPage(nora, plan, undefined, { agreed: true });
    const [first, second] = [...kept.checkouts.values()];
    expect([first!.status, second!.status]).toEqual(["expired", "open"]);
    // Paid there, and no message has told us yet.
    const { at, id } = pay(second!);
    expect(await planPage(nora, "PLUS", undefined, { agreed: true })).toBe(`https://liber.example/pricing?paid=${id}`);
    expect(kept.checkouts.size).toBe(2);
    expect(await planOf(tx, nora)).toMatchObject({ plan: "PRO" });
    // Once it is over, it can be bought again.
    await changed(at, { status: "canceled" }, "deleted");
    expect(await planPage(nora, "PLUS", undefined, { agreed: true })).toBe("https://checkout.stripe.com/pay");
  }));

  it("is over once Stripe no longer knows it, and can be bought again", () => undone(async (tx) => {
    const nora = await seller(tx);
    const at = await started(nora, "PLUS");
    kept.subscriptions.delete(at.id);
    deletedCustomers.add(at.customer);
    expect(await planPage(nora, "PLUS", undefined, { agreed: true })).toBe("https://checkout.stripe.com/pay");
    expect(asked.sessions).not.toHaveProperty("customer");
    expect(await tx.sellerSubscription.findUnique({ select: { renews: true, status: true }, where: { id: at.id } })).toEqual({ renews: false, status: "ENDED" });
    expect(reportError).toHaveBeenCalledOnce();
  }));

  it("is kept for two weeks after a declined card, and no longer", () => undone(async (tx) => {
    const nora = await seller(tx);
    const at = await started(nora, "PLUS");
    await changed(at, { current_period_end: seconds(60), status: "past_due" });
    const mine = await planOf(tx, nora);
    expect(mine).toMatchObject({ isUnpaid: true, plan: "PLUS" });
    expect(daysLeft(mine)).toBe(14);
    await changed(at); // another try, and no longer than before
    expect((await planOf(tx, nora)).until).toEqual(mine.until);
    expect((await said(tx, nora)).filter((type) => type === "PLAN_UNPAID")).toHaveLength(1);
    await changed(at, { status: "active" });
    expect(daysLeft(await planOf(tx, nora))).toBe(60);
    expect(await said(tx, nora)).not.toContain("PLAN_UNPAID");

    await changed(at, { status: "past_due" });
    await run();
    expect(at.status).toBe("past_due");
    await tx.sellerSubscription.update({ data: { until: new Date(Date.now() - 1_000) }, where: { id: at.id } });
    await run();
    expect(at.status).toBe("canceled");
    expect(await planOf(tx, nora)).toEqual(FREE);
  }));

  it("ends when a bill of this month is refunded or the bank takes the money back, and not for an older one", () => undone(async (tx) => {
    const nora = await seller(tx);
    const at = await started(nora, "PRO");
    at.current_period_start = seconds(-5);
    const [older, first] = [bill(at, 35), bill(at, 5)];
    bill(at, 2); // they changed the plan since
    await refunded(first, false);
    await refunded(older);
    await refunded("pi_of_an_id_check");
    expect(at.status).toBe("active");
    await refunded(first);
    expect(at.status).toBe("canceled");
    expect(await planOf(tx, nora)).toEqual(FREE);
    await refunded(first); // Stripe tells it twice
    const next = await started(nora, "PRO");
    await heardOfPlan({ data: { object: { payment_intent: bill(next, 60) } }, type: "charge.dispute.created" });
    expect(await planOf(tx, nora)).toEqual(FREE);
  }));

  it("is written down by the job when no message came: a renewal, and the end", () => undone(async (tx) => {
    const nora = await seller(tx);
    const at = await started(nora, "PLUS");
    const over = () => tx.sellerSubscription.update({ data: { until: new Date(Date.now() - 60_000) }, where: { id: at.id } });
    await over();
    expect(await planOf(tx, nora)).toMatchObject({ plan: "PLUS" }); // nothing is taken away meanwhile
    at.current_period_end = seconds(31);
    await run();
    expect(daysLeft(await planOf(tx, nora))).toBe(31);
    await over();
    at.status = "canceled";
    await run();
    expect(await planOf(tx, nora)).toEqual(FREE);
  }));

  it("is not charged again once the account is closed or suspended", () => undone(async (tx) => {
    const [nora, theo] = [await seller(tx), await seller(tx)];
    const [hers, his] = [await started(nora, "PLUS"), await started(theo, "PRO")];
    await changed(his, { status: "past_due" });
    await tx.user.updateMany({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: { in: [nora, theo] } } });
    await run();
    expect([hers.status, hers.cancel_at_period_end, his.status]).toEqual(["active", true, "canceled"]);
    expect(await said(tx, theo)).not.toContain("PLAN_ENDED");
  }));

  it("paid with a test card counts no longer once real cards are taken", () => undone(async (tx) => {
    const nora = await seller(tx);
    await started(nora, "PRO");
    vi.stubEnv("STRIPE_SECRET_KEY", ["sk", "live", "placeholder"].join("_"));
    expect(await planOf(tx, nora)).toEqual(FREE);
  }));
});

describe("what a plan has room for", () => {
  it("is asked for a new home, and one that is there stays", () => undone(async (tx) => {
    const nora = await seller(tx);
    await refuseWhenListFull(tx, nora);
    await home(tx, nora);
    expect(await refusal(tx, () => refuseWhenListFull(tx, nora))).toMatchObject({ code: "PLAN_LIMIT", message: "You have 1 home, and Free has room for 1. For one more, get Plus or archive one." });
    const at = await started(nora, "PLUS");
    for (let count = 1; count < PLANS.PLUS.homes; count += 1) { await refuseWhenListFull(tx, nora); await home(tx, nora); }
    expect(await listFull(tx, nora)).toEqual({ archive: 1, homes: 3, isPaying: true, name: "Plus", plan: "PRO", room: 3 });
    await refunded(bill(at));
    expect(await tx.sellerProperty.count({ where: { archivedAt: null, ownerUserId: nora } })).toBe(3);
    // Plus would be full again with what is there.
    expect(await listFull(tx, nora)).toEqual({ archive: 3, homes: 3, isPaying: false, name: "Free", plan: "PRO", room: 1 });
    await tx.sellerProperty.createMany({ data: Array.from({ length: PLANS.PRO.homes }, () => ({ ownerUserId: nora, propertyType: "HOME" as const })) });
    expect(await refusal(tx, () => refuseWhenListFull(tx, nora))).toMatchObject({ code: "CONFLICT" });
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
    await started(sellerId, "PRO");
    expect(await invitesLeft(sellerId)).toMatchObject({ days: 30, left: 60 });
    // A day has its own limit, for everybody. It is told once it stops them.
    const buyers = await Promise.all(Array.from({ length: INVITES_PER_DAY }, () => buyer(tx)));
    const propertyId = await home(tx, sellerId);
    for (const [index, { profileId }] of buyers.entries()) {
      if (index === INVITES_PER_DAY - 1) expect(await invitesLeft(sellerId)).toMatchObject({ days: 30, left: 36 });
      await invite(tx, { profileId, propertyId, sellerId });
    }
    expect(await invitesLeft(sellerId)).toMatchObject({ days: 1, left: 0, most: INVITES_PER_DAY });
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
    expect(await refusal(tx, () => planPage(nora, "PLUS", undefined, { agreed: true }))).toMatchObject({ code: "NOT_FOUND" });
  }));
});

it("the ID check comes with a plan, also when it has been opened to pay for already", () => undone(async (tx) => {
  const nora = await person(tx, ["SELLER"]);
  expect(await continueCheck(nora, undefined)).toBe("https://checkout.stripe.com/pay");
  const { id } = await paid(nora, "PLUS");
  await inTransaction(() => heard(id));
  await continueCheck(nora, undefined);
  expect((await currentCheck(nora)).check).toMatchObject({ status: "PAID" });
  expect(await tx.identityCheck.findMany({ select: { amountCents: true }, where: { userId: nora } })).toEqual([{ amountCents: 0 }]);
}));
