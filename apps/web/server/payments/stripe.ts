import { createHmac, timingSafeEqual } from "node:crypto";

/** Fields we rely on do not change under us when Stripe moves the account on. */
const VERSION = "2024-06-20";
const TIMEOUT_MS = 10_000;
/** How old a signed message may be, so that nobody can send a copied one again later. */
const SIGNED_FOR = 300;

const secretKey = () => process.env.STRIPE_SECRET_KEY?.trim() ?? "";
const webhookSecret = () => process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
/** Without both keys nobody is asked for a check, and everything else works as before. */
export const hasStripe = () => Boolean(secretKey() && webhookSecret());
/** Real cards and real IDs. What the test keys gave counts no longer once this is true. */
export const isLive = () => /^[rs]k_live_/.test(secretKey());
/** Whether an ID from there proves anything. With test keys anybody passes with a made-up one; the stand-in is only ever here. */
export const isProof = () => isLive() || origin() !== STRIPE;

const STRIPE = "https://api.stripe.com";
/** Somewhere else only on this computer: the local site has a stand-in (scripts/local/stripe.mjs). */
function origin() {
  const own = process.env.STRIPE_LOCAL_ORIGIN?.trim();
  return own && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(own) ? own : STRIPE;
}

type Fields = Record<string, string>;
/** What Stripe tells us. Only which thing it is about is taken from it: how that stands is asked for. */
export type StripeEvent = { data?: { object?: { client_reference_id?: unknown; id?: unknown; metadata?: { check?: unknown; plan?: unknown }; payment_intent?: unknown; refunded?: unknown } }; type?: unknown };
export type Checkout = {
  amount_total: number | null; client_reference_id: string | null; created: number; id: string; metadata: Record<string, string> | null; payment_intent: string | null; payment_status: "no_payment_required" | "paid" | "unpaid"; status: "complete" | "expired" | "open"; subscription?: string | null; url: string | null;
};
export type Subscription = {
  /** Both say that it ends: a date, or the end of what is paid for. */
  cancel_at: number | null; cancel_at_period_end: boolean;
  created: number; current_period_end: number; current_period_start: number; customer: string; id: string;
  items: { data: { id: string; price: Price }[] };
  metadata: Record<string, string>;
  status: "active" | "canceled" | "incomplete" | "incomplete_expired" | "past_due" | "paused" | "trialing" | "unpaid";
};
export type Price = { id: string; lookup_key: string | null; metadata: Record<string, string>; product: string };
export type Verification = {
  id: string;
  last_error: { code: string | null } | null;
  /** Set once we have asked for everything about it to be deleted. */
  redaction?: { status: string } | null;
  status: "canceled" | "processing" | "requires_input" | "verified";
  url: string | null;
  verified_outputs?: { address?: { city: string | null; line1: string | null; line2: string | null; postal_code: string | null } | null; first_name: string | null; last_name: string | null } | null;
};

/** Stripe said no. Their sentence can repeat what was sent, so only the code is kept. */
class StripeError extends Error {
  constructor(status: number, readonly code: string) {
    super(`Stripe answered ${status} ${code}`.trim());
    this.name = "StripeError";
  }
}
/** Stripe knows nothing by that number: it was deleted there. */
export const isMissing = (error: unknown) => error instanceof StripeError && error.code === "resource_missing";

/** `once`: the same words never make a second one, also when an answer got lost and we ask again. */
async function ask<T>(path: string, { ends = false, fields, isAgain = false, once }: { ends?: boolean; fields?: Fields; isAgain?: boolean; once?: string } = {}): Promise<T> {
  const response = await fetch(`${origin()}/v1/${path}`, {
    body: fields && new URLSearchParams(fields),
    cache: "no-store",
    headers: { Authorization: `Bearer ${secretKey()}`, "Stripe-Version": VERSION, ...(once ? { "Idempotency-Key": once } : {}) },
    method: ends ? "DELETE" : fields ? "POST" : "GET",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await response.json().catch(() => null) as { error?: { code?: string; type?: string } } | null;
  if (response.ok && body) return body as T;
  // Stripe repeats a fault of its own for a whole day when it is asked with the same words. Ten minutes later it is another question.
  if (once && !isAgain && response.headers.get("Idempotent-Replayed") === "true") return ask<T>(path, { ends, fields, isAgain: true, once: `${once}:${Math.floor(Date.now() / 600_000)}` });
  throw new StripeError(response.status, body?.error?.code ?? body?.error?.type ?? "");
}

export const openCheckout = (fields: Fields, once: string) => ask<Checkout>("checkout/sessions", { fields, once });
export const readCheckout = (id: string) => ask<Checkout>(`checkout/sessions/${encodeURIComponent(id)}`);
/** Also when a code took the whole price off: then nothing was paid, and nothing is owed. */
export const isPaid = ({ payment_status, status }: Pick<Checkout, "payment_status" | "status">) => payment_status === "paid" || (payment_status === "no_payment_required" && status === "complete");
/** The page that somebody paid on. Null when none of ours took this payment. */
export const findCheckout = async (paymentIntentId: string) => (await list<Checkout>(`checkout/sessions?${new URLSearchParams({ limit: "1", payment_intent: paymentIntentId })}`))[0] ?? null;
export const closeCheckout = (id: string) => ask<Checkout>(`checkout/sessions/${encodeURIComponent(id)}/expire`, { fields: {} });
export const openVerification = (fields: Fields, once: string) => ask<Verification>("identity/verification_sessions", { fields, once });
export const readVerification = (id: string) => ask<Verification>(`identity/verification_sessions/${encodeURIComponent(id)}?expand[]=verified_outputs`);

/** Stripe deletes the pictures, the face and the numbers of an ID. That it was checked, and when, stays. It takes up to four days. */
export const redactVerification = (id: string) => ask<{ id: string }>(`identity/verification_sessions/${encodeURIComponent(id)}/redact`, { fields: {} });
/** The address, the card and everything else about somebody who had a plan. Their bills stay. */
export const deleteCustomer = (id: string) => ask<{ id: string }>(`customers/${encodeURIComponent(id)}`, { ends: true });

export const readSubscription = (id: string) => ask<Subscription>(`subscriptions/${encodeURIComponent(id)}`);
/** It runs until the end of what is paid for. Somebody can take that back until then. */
export const stopRenewing = (id: string) => ask<Subscription>(`subscriptions/${encodeURIComponent(id)}`, { fields: { cancel_at_period_end: "true" } });
/** It is over now, and an open bill is not tried again. */
export const endSubscription = (id: string) => ask<Subscription>(`subscriptions/${encodeURIComponent(id)}`, { ends: true });
/** The bill of a subscription that a payment was for. Null for everything that is paid once. */
export const readBillOf = async (paymentIntentId: string) =>
  (await ask<{ invoice: { created: number; subscription: string | null } | null }>(`payment_intents/${encodeURIComponent(paymentIntentId)}?expand[]=invoice`)).invoice;

const list = <T>(path: string) => ask<{ data: T[] }>(path).then(({ data }) => data);
export const findPrices = (keys: string[]) => list<Price>(`prices?${new URLSearchParams([["active", "true"], ...keys.map((key) => ["lookup_keys[]", key])])}`);
export const makePrice = (fields: Fields, once: string) => ask<Price>("prices", { fields, once });
/** What people can do on Stripe's own pages about their subscription. */
export const findPortals = () => list<{ id: string; metadata: Record<string, string> | null }>("billing_portal/configurations?active=true&limit=100");
export const makePortal = (fields: Fields, once: string) => ask<{ id: string }>("billing_portal/configurations", { fields, once });
export const openPortal = (fields: Fields) => ask<{ url: string }>("billing_portal/sessions", { fields });

/** Whether Stripe wrote this message, and just now: "t=<seconds>,v1=<signature>,…" over the bytes as they came. */
export function isFromStripe(text: string, header: string | null, now = Date.now()) {
  const secret = webhookSecret();
  if (!secret || !header) return false;
  const parts = header.split(",").map((part) => part.split("=", 2) as [string, string | undefined]);
  const at = parts.find(([name]) => name === "t")?.[1] ?? "";
  if (!/^\d+$/.test(at) || Math.abs(now / 1_000 - Number(at)) > SIGNED_FOR) return false;
  const wanted = createHmac("sha256", secret).update(`${at}.${text}`).digest();
  return parts.some(([name, value]) => {
    const given = name === "v1" && value ? Buffer.from(value, "hex") : null;
    return given?.length === wanted.length && timingSafeEqual(given, wanted);
  });
}
