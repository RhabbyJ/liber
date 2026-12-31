import { randomUUID } from "node:crypto";
import { Prisma } from "@liber/db";
import { MAX_HOMES, PAID_PLANS, PLANS, type PaidPlan, type Plan } from "@liber/validators";
import { date } from "../../lib/format";
import { audit } from "../audit";
import { inTransaction, type Tx } from "../core/db";
import { notFound, unavailable } from "../core/errors";
import { reportError } from "../core/report";
import { notify } from "../notify/notify";
import { hasStripe, isLive, isPaid, openCheckout, readCheckout, type StripeEvent } from "../payments/stripe";
import { configuredSiteOrigin } from "../site-origin";

// A seller pays once at Stripe for a pass, see PLANS. Both the message from Stripe and the seller who comes back lead to the
// same question, whether that page was paid, and one payment is one pass however often it is asked.

export const PLANS_PAGE = "/pricing";

type Client = Pick<Tx, "sellerPass">;
/** Not refunded, and paid the way that counts now: a test card buys nothing once real ones are taken. */
const counted = (userId: string, now: Date) => ({ endsAt: { gt: now }, isLive: isLive(), refundedAt: null, userId }) satisfies Prisma.SellerPassWhereInput;

/** The plan somebody has now, and until when with everything they have paid ahead for. */
export async function planOf(client: Client, userId: string): Promise<{ plan: Plan; until: Date | null }> {
  const now = new Date();
  const passes = await client.sellerPass.findMany({ orderBy: { endsAt: "desc" }, select: { endsAt: true, plan: true, startsAt: true }, where: counted(userId, now) });
  const plan = [...PAID_PLANS].reverse().find((paid) => passes.some((pass) => pass.plan === paid && pass.startsAt <= now)) ?? "FREE";
  return { plan, until: passes.find((pass) => pass.plan === plan)?.endsAt ?? null };
}

/** "Plus until Mar 31, 2027", or "Free". */
export const planText = ({ plan, until }: { plan: Plan; until: Date | null }) => `${PLANS[plan].name}${until ? ` until ${date(until)}` : ""}`;

/** How many homes a seller can have, and invites in PLAN_DAYS. Without Stripe nobody can buy more, so there is nothing to run out of. */
export async function limitsOf(client: Client, userId: string): Promise<{ homes: number; invites: number | null }> {
  return hasStripe() ? PLANS[(await planOf(client, userId)).plan] : { homes: MAX_HOMES, invites: null };
}

/** The ID check comes with every pass. */
export const includesCheck = async (client: Client, userId: string) => (await planOf(client, userId)).plan !== "FREE";

/** The page at Stripe where this pass is paid. */
export async function buyPass(userId: string, plan: PaidPlan, next: string | undefined): Promise<string> {
  if (!hasStripe()) throw notFound();
  const site = configuredSiteOrigin();
  if (!site) throw new Error("SITE_URL is missing, so nobody could come back from Stripe.");
  const { months, name, price } = PLANS[plan];
  const back = next ? `next=${encodeURIComponent(next)}` : "";
  const session = await openCheckout({
    allow_promotion_codes: "true",
    cancel_url: `${site}${PLANS_PAGE}${back && `?${back}`}`,
    client_reference_id: userId,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][product_data][name]": `LiberDoor ${name}, ${months} months`,
    "line_items[0][price_data][unit_amount]": String(price * 100),
    "line_items[0][quantity]": "1",
    "metadata[plan]": plan,
    "metadata[user]": userId,
    mode: "payment",
    "payment_method_types[0]": "card",
    // Stripe puts the number of its page there.
    success_url: `${site}${PLANS_PAGE}?paid={CHECKOUT_SESSION_ID}${back && `&${back}`}`,
  }, `pass:${randomUUID()}`).catch((error: unknown) => { throw unavailable(error); });
  return session.url!;
}

/** Writes down the pass that was paid on this page of Stripe's. Null when it is not paid or was refunded, sells no pass, or is somebody else's (`userId`). */
export async function takePass(sessionId: string, userId?: string): Promise<{ plan: PaidPlan; until: Date } | null> {
  const checkout = await readCheckout(sessionId);
  const plan = PAID_PLANS.find((one) => one === checkout.metadata?.plan);
  const buyer = checkout.metadata?.user;
  if (!plan || !buyer || !isPaid(checkout) || (userId && userId !== buyer)) return null;
  return inTransaction(async (tx) => {
    const [found] = await tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM public."User" WHERE id = ${buyer}::uuid FOR NO KEY UPDATE`;
    if (!found) { await reportError("Somebody paid for a pass and has no account anymore. Refund it in Stripe.", new Error(sessionId)); return null; }
    const known = await tx.sellerPass.findUnique({ select: { endsAt: true, refundedAt: true }, where: { checkoutSessionId: sessionId } });
    if (known) return known.refundedAt ? null : { plan, until: known.endsAt };
    const now = new Date();
    // It goes on after what they have of the same plan, or of a bigger one.
    const as = PAID_PLANS.slice(PAID_PLANS.indexOf(plan));
    const last = await tx.sellerPass.findFirst({ orderBy: { endsAt: "desc" }, select: { endsAt: true }, where: { ...counted(buyer, now), plan: { in: as } } });
    const startsAt = last?.endsAt ?? now;
    const until = monthsLater(startsAt, PLANS[plan].months);
    await moveOthers(tx, { from: until, ms: until.getTime() - startsAt.getTime(), plan, userId: buyer });
    const { id } = await tx.sellerPass.create({
      data: { amountCents: checkout.amount_total ?? 0, checkoutSessionId: sessionId, endsAt: until, isLive: isLive(), paymentIntentId: checkout.payment_intent, plan, startsAt, userId: buyer }, select: { id: true },
    });
    await audit(tx, { action: "pass.bought", actorId: buyer, details: { cents: checkout.amount_total ?? 0, plan, until: until.toISOString() }, target: { id: buyer, type: "user" } });
    await notify(tx, "PASS_STARTED", buyer, { passId: id, plan: PLANS[plan].name, until: date(until) });
    return { plan, until };
  });
}

/**
 * Nobody loses what is left of a smaller pass while a bigger one runs: it waits for as long. After a refund (`ms` below zero)
 * it comes back by the time the refunded one still had, and so does what was to follow that one.
 */
const moveOthers = (tx: Tx, { from, ms, plan, userId }: { from: Date; ms: number; plan: PaidPlan; userId: string }) => {
  const by = Prisma.sql`make_interval(secs => ${ms / 1_000}::double precision)`;
  return tx.$executeRaw`
    UPDATE public."SellerPass" SET "startsAt" = "startsAt" + ${by}, "endsAt" = "endsAt" + ${by}
    WHERE "userId" = ${userId}::uuid AND "refundedAt" IS NULL AND "isLive" = ${isLive()} AND "endsAt" > timezone('utc', now())
      AND (plan::text = ANY (${PAID_PLANS.slice(0, PAID_PLANS.indexOf(plan))}::text[]) OR plan::text = ${plan} AND "startsAt" >= ${from})`;
};

/** January 31 and a month is the last of February, and not early March. */
export function monthsLater(from: Date, months: number) {
  const to = new Date(from);
  to.setUTCMonth(to.getUTCMonth() + months);
  if (to.getUTCDate() !== from.getUTCDate()) to.setUTCDate(0);
  return to;
}

/** The money went back, by us or by the person's bank. */
const endPass = (paymentIntentId: string) => inTransaction(async (tx) => {
  const [pass] = await tx.$queryRaw<{ endsAt: Date; id: string; ms: number; plan: PaidPlan; userId: string }[]>`
    UPDATE public."SellerPass" SET "refundedAt" = timezone('utc', now()) WHERE "paymentIntentId" = ${paymentIntentId} AND "refundedAt" IS NULL
    RETURNING id, plan, "endsAt", "userId"::text, (greatest(0, extract(epoch FROM "endsAt" - greatest("startsAt", timezone('utc', now())))) * 1000)::double precision AS ms`;
  if (!pass) return;
  await moveOthers(tx, { from: pass.endsAt, ms: -pass.ms, plan: pass.plan, userId: pass.userId });
  await audit(tx, { action: "pass.refunded", actorId: null, details: { plan: pass.plan }, target: { id: pass.userId, type: "user" } });
});

export async function heardOfPass({ data, type }: StripeEvent) {
  const object = data?.object ?? {};
  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") && object.metadata?.plan) await takePass(String(object.id ?? ""));
  else if (((type === "charge.refunded" && object.refunded === true) || type === "charge.dispute.created") && typeof object.payment_intent === "string") await endPass(object.payment_intent);
}
