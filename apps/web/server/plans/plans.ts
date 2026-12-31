import { randomUUID } from "node:crypto";
import { prisma } from "@liber/db";
import { MAX_HOMES, PLAN_DAYS, PLANS, type PaidPlan, type Plan } from "@liber/validators";
import { countOf, date } from "../../lib/format";
import { PLANS_PAGE } from "../../lib/plans-link";
import { audit } from "../audit";
import { inTransaction, type Tx } from "../core/db";
import { notFound, unavailable } from "../core/errors";
import { reportError } from "../core/report";
import { notify } from "../notify/notify";
import {
  endSubscription, hasStripe, isLive, isPaid, openCheckout, readBillOf, readCheckout, readSubscription, stopRenewing, type StripeEvent, type Subscription,
} from "../payments/stripe";
import { configuredSiteOrigin } from "../site-origin";
import { managePage, planOfPrice, planPrices } from "./offer";

// Stripe runs the subscriptions: it charges every month, tries a declined card again, and has the pages to change or cancel
// one. We keep a copy of how each stands. A message from Stripe, somebody who comes back from there and the job all do the
// same, ask Stripe and write down the answer, so nothing is lost or done twice when one of them is late, missing or comes again.

const DAY = 86_400_000;
/** How long a plan is kept after a card was declined. Stripe tries it again meanwhile. */
const GRACE = 14 * DAY;
/** A renewal that we hear of late takes nothing away in between. */
const LATE = 2 * DAY;

type Client = Pick<Tx, "sellerSubscription">;
/** Paid the way that counts now: a test card buys nothing once real ones are taken. */
const running = (userId: string) => ({ isLive: isLive(), status: { not: "ENDED" }, userId }) as const;
/** Two at once are only there for a moment, see `write`. */
const runningOf = (client: Client, userId: string) => client.sellerSubscription.findFirst({ orderBy: { createdAt: "desc" }, where: running(userId) });

export type MyPlan = {
  /** The last payment failed. */
  isUnpaid: boolean;
  plan: Plan;
  /** Whether it goes on by itself at `until`. */
  renews: boolean;
  until: Date | null;
};
const FREE: MyPlan = { isUnpaid: false, plan: "FREE", renews: false, until: null };

/** The plan somebody has now. */
export async function planOf(client: Client, userId: string): Promise<MyPlan> {
  const mine = await runningOf(client, userId);
  return mine && mine.until.getTime() + LATE > Date.now() ? { isUnpaid: mine.status === "UNPAID", plan: mine.plan, renews: mine.renews, until: mine.until } : FREE;
}

/** "Plus, renews Mar 31, 2027", or "Free". */
export function planText({ isUnpaid, plan, renews, until }: MyPlan) {
  if (!until) return PLANS[plan].name;
  return `${PLANS[plan].name}, ${isUnpaid ? "payment failed, kept until" : renews ? "renews" : "ends"} ${date(until)}`;
}

/** How many homes a seller can have, and invites in PLAN_DAYS. Without Stripe nobody can buy more, so there is nothing to run out of. */
export async function limitsOf(client: Client, userId: string): Promise<{ homes: number; invites: number | null; name?: string }> {
  return hasStripe() ? PLANS[(await planOf(client, userId)).plan] : { homes: MAX_HOMES, invites: null };
}

/** The ID check comes with every paid plan. */
export const includesCheck = async (client: Client, userId: string) => (await planOf(client, userId)).plan !== "FREE";

/** The page at Stripe to go to: to begin a plan, to change to `plan`, or without one to manage what is there. */
export async function planPage(userId: string, plan: PaidPlan | undefined, next: string | undefined): Promise<string> {
  if (!hasStripe()) throw notFound();
  const site = configuredSiteOrigin();
  if (!site) throw new Error("SITE_URL is missing, so nobody could come back from Stripe.");
  const page = (query: string) => `${site}${PLANS_PAGE}?${[query, next && `next=${encodeURIComponent(next)}`].filter(Boolean).join("&")}`;
  try {
    await askAgain(userId);
    const mine = await runningOf(prisma, userId);
    if (mine) {
      const changes = plan && plan !== mine.plan;
      if (changes && (!mine.renews || mine.status !== "ACTIVE")) return page(""); // it has to go on first, which our page says
      const now = changes ? await readSubscription(mine.id) : null;
      return await managePage({ back: page("changed=yes"), customerId: mine.customerId, site, ...(now ? { to: { itemId: now.items.data[0]!.id, plan: plan!, subscriptionId: mine.id } } : {}) });
    }
    if (!plan) return page("changed=yes"); // it has ended meanwhile
    return await checkoutPage(userId, plan, page);
  } catch (error) {
    throw unavailable(error);
  }
}

async function checkoutPage(userId: string, plan: PaidPlan, page: (query: string) => string) {
  const [before, { email }, prices] = await Promise.all([
    prisma.sellerSubscription.findFirst({ orderBy: { createdAt: "desc" }, select: { customerId: true }, where: { isLive: isLive(), userId } }),
    prisma.user.findUniqueOrThrow({ select: { email: true }, where: { id: userId } }),
    planPrices(),
  ]);
  const session = await openCheckout({
    allow_promotion_codes: "true",
    cancel_url: page(""),
    client_reference_id: userId,
    // Whoever comes back is the same customer, with their old bills.
    ...(before ? { customer: before.customerId } : { customer_email: email }),
    "line_items[0][price]": prices[plan].id,
    "line_items[0][quantity]": "1",
    "metadata[plan]": plan,
    "metadata[user]": userId,
    mode: "subscription",
    "payment_method_types[0]": "card",
    "subscription_data[metadata][user]": userId,
    // Stripe puts the number of its page there.
    success_url: page("paid={CHECKOUT_SESSION_ID}"),
  }, `plan:${randomUUID()}`);
  return session.url!;
}

/** The plan that was begun on this page of Stripe's. Null when it is not paid, sells no plan, or is somebody else's (`userId`). */
export async function takePlan(sessionId: string, userId?: string): Promise<MyPlan | null> {
  const checkout = await readCheckout(sessionId);
  const buyer = checkout.metadata?.user;
  if (!checkout.metadata?.plan || !buyer || !checkout.subscription || !isPaid(checkout) || (userId && userId !== buyer)) return null;
  await settle(checkout.subscription);
  const mine = await planOf(prisma, buyer);
  return mine.plan === "FREE" ? null : mine;
}

/** Asks how everything stands that this person still pays for, for when they come back from Stripe's page. */
export async function askAgain(userId: string) {
  for (const { id } of await prisma.sellerSubscription.findMany({ select: { id: true }, where: running(userId) })) await settle(id);
}

/** Asks Stripe about a subscription and writes down the answer. */
async function settle(id: string) {
  const asked = new Date();
  await write(await readSubscription(id), asked);
}

/** Everything else is over, or never began. */
const STATUS: Partial<Record<Subscription["status"], "ACTIVE" | "UNPAID">> = { active: "ACTIVE", past_due: "UNPAID", trialing: "ACTIVE" };
const at = (seconds: number) => new Date(seconds * 1_000);

async function write(now: Subscription, readAt: Date) {
  const plan = planOfPrice(now.items.data[0]?.price);
  const userId = now.metadata.user;
  if (!plan || !userId) return; // sold by hand in Stripe, and none of ours
  const status = STATUS[now.status] ?? ("ENDED" as const);
  const renews = status !== "ENDED" && now.cancel_at === null && !now.cancel_at_period_end;

  const older = await inTransaction(async (tx) => {
    const [owner] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text FROM public."User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
    if (!owner) { await reportError("Somebody pays for a plan and has no account anymore. Cancel it in Stripe.", new Error(now.id)); return []; }
    const before = await tx.sellerSubscription.findUnique({ where: { id: now.id } });
    if (before ? before.readAt > readAt : status === "ENDED") return []; // an older answer, or one that never began
    const until = status !== "UNPAID" ? at(now.cancel_at ?? now.current_period_end) : before?.status === "UNPAID" ? before.until : new Date(readAt.getTime() + GRACE);
    const data = { customerId: now.customer, isLive: isLive(), plan, readAt, renews, status, until, userId };
    await tx.sellerSubscription.upsert({ create: { ...data, createdAt: at(now.created), id: now.id }, select: { id: true }, update: data, where: { id: now.id } });
    const { homes, invites } = PLANS.FREE;
    const say = { at: readAt.getTime(), free: `${countOf(homes, "home")} and ${invites} invites in ${PLAN_DAYS} days`, plan: PLANS[plan].name, subscriptionId: now.id, until: date(until) };
    const note = (action: string, actorId: string | null) => audit(tx, { action, actorId, details: { plan }, target: { id: userId, type: "user" } });
    if (!before) {
      await note("plan.started", userId);
      await notify(tx, "PLAN_STARTED", userId, say);
    } else {
      if (status !== "ENDED" && plan !== before.plan) await note("plan.changed", userId);
      if (status === "UNPAID" && before.status !== "UNPAID") await notify(tx, "PLAN_UNPAID", userId, { ...say, at: until.getTime() });
      // Changed, cancelled, kept after all, or paid after a card was declined.
      if (status === "ACTIVE" && owner.status === "ACTIVE" && (plan !== before.plan || renews !== before.renews || before.status !== "ACTIVE")) {
        await notify(tx, renews ? "PLAN_CHANGED" : "PLAN_ENDING", userId, say);
      }
      if (status === "ENDED" && before.status !== "ENDED") {
        await note("plan.ended", null);
        // Not to whoever has left, nor when another one has taken its place.
        if (owner.status === "ACTIVE" && !await tx.sellerSubscription.count({ where: running(userId) })) await notify(tx, "PLAN_ENDED", userId, say);
      }
    }
    // Paid on two pages at once: the newest counts.
    return tx.sellerSubscription.findMany({ orderBy: { createdAt: "desc" }, select: { id: true }, skip: 1, where: running(userId) });
  });
  for (const { id } of older) {
    await end(id);
    await reportError("Somebody paid for two plans at once. We ended the older one: refund it in Stripe.", new Error(id));
  }
}

async function end(id: string) {
  const asked = new Date();
  const now = await readSubscription(id);
  // Stripe knows none that has ended already by that number any more.
  await write(now.status === "canceled" || now.status === "incomplete_expired" ? now : await endSubscription(id), asked);
}

/**
 * What no message told us: a renewal, a cancelled plan that is over, a card that was declined for too long. And whoever has
 * closed their account or was suspended is not charged again.
 */
export async function settleDue(deadline: number) {
  if (!hasStripe()) return 0;
  const due = await prisma.sellerSubscription.findMany({
    orderBy: { until: "asc" }, select: { id: true, user: { select: { status: true } } }, take: 100,
    where: { isLive: isLive(), OR: [{ until: { lt: new Date() } }, { OR: [{ renews: true }, { status: "UNPAID" }], user: { status: { not: "ACTIVE" } } }], status: { not: "ENDED" } },
  });
  let settled = 0;
  let problem: unknown;
  for (const { id, user } of due) {
    if (Date.now() > deadline) break;
    try {
      await settle(id);
      const now = await prisma.sellerSubscription.findUniqueOrThrow({ where: { id } });
      const isGone = user.status !== "ACTIVE";
      if (now.status === "UNPAID" && (isGone || now.until < new Date())) await end(id);
      else if (now.status === "ACTIVE" && now.renews && isGone) {
        const asked = new Date();
        await write(await stopRenewing(id), asked);
      }
      settled += 1;
    } catch (error) { problem ??= error; } // one that fails holds up nobody behind it
  }
  if (problem) throw problem;
  return settled;
}

/**
 * The money went back, by us or by the person's bank. A bill from an earlier month we may give back, and they stay. Every
 * change of plan writes another bill for the same month, so the last one alone does not tell. An hour, for two clocks.
 */
async function moneyBack(paymentIntentId: string, isDisputed: boolean) {
  const bill = await readBillOf(paymentIntentId);
  if (!bill?.subscription || !await prisma.sellerSubscription.count({ where: { id: bill.subscription, status: { not: "ENDED" } } })) return;
  if (isDisputed || bill.created > (await readSubscription(bill.subscription)).current_period_start - 3_600) await end(bill.subscription);
}

/** Something happened at Stripe. What it says is only taken for which plan it is about. */
export async function heardOfPlan({ data, type }: StripeEvent) {
  const object = data?.object ?? {};
  const id = String(object.id ?? "");
  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") && object.metadata?.plan) await takePlan(id);
  else if (typeof type === "string" && type.startsWith("customer.subscription.")) await settle(id);
  else if (((type === "charge.refunded" && object.refunded === true) || type === "charge.dispute.created") && typeof object.payment_intent === "string") {
    await moneyBack(object.payment_intent, type === "charge.dispute.created");
  }
}
