// A stand-in for Stripe on this computer: the few answers server/payments/stripe.ts asks for, a page to "pay" on, one to
// "show an ID" on and one to manage a plan on, and the signed messages to the site. What happens by itself at the real one is
// a POST here: /pay/<id>/refund, and /plan/<subscription>/renew, /decline, /end, /refund or /dispute. No money, no ID and no real Stripe
// account is near it.
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const PORT = 12111;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const WEBHOOK_SECRET = "placeholder-local-only-webhook";
export const STRIPE_ENVIRONMENT = { STRIPE_LOCAL_ORIGIN: ORIGIN, STRIPE_SECRET_KEY: "placeholder-local-only", STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET };

export function startStripe(siteUrl) {
  const checkouts = new Map();
  const verifications = new Map();
  const once = new Map();
  const prices = new Map();
  const portals = new Map();
  const portalPages = new Map();
  const subscriptions = new Map();
  /** What a page to pay on sells, if it is a plan. */
  const plansSold = new Map();

  const seconds = () => Math.floor(Date.now() / 1000);
  /** What is behind "metadata[…]" and the like. */
  const inside = (fields, name) => Object.fromEntries([...fields].flatMap(([field, value]) => (field.startsWith(`${name}[`) ? [[field.slice(name.length + 1, -1), value]] : [])));
  /** Another month is paid for, with a bill of its own. */
  const charge = (subscription, months = 1) => {
    const end = new Date(subscription.current_period_end * 1000);
    end.setUTCMonth(end.getUTCMonth() + months);
    return Object.assign(subscription, { current_period_end: Math.floor(end / 1000), current_period_start: subscription.current_period_end, status: "active" });
  };
  const change = (subscription, changes, type = "updated") => { Object.assign(subscription, changes); return tell(`customer.subscription.${type}`, subscription); };
  const endNow = (subscription) => change(subscription, { status: "canceled" }, "deleted");

  async function tell(type, object) {
    const text = JSON.stringify({ data: { object }, type });
    const at = seconds();
    const signature = createHmac("sha256", WEBHOOK_SECRET).update(`${at}.${text}`).digest("hex");
    const answer = await fetch(`${siteUrl}/api/stripe/webhook`, { body: text, headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${at},v1=${signature}` }, method: "POST" }).catch(() => null);
    if (!answer?.ok) console.error(`The site did not take ${type}: ${answer?.status ?? "no answer"}.`);
  }

  /** Prices, subscriptions and the page to manage them. */
  function plans(method, path, query, fields) {
    const [, customer] = /^\/v1\/customers\/([^/]+)$/.exec(path) ?? [];
    if (customer) return method === "DELETE" && [...subscriptions.values()].some((one) => one.customer === customer) ? { deleted: true, id: customer } : undefined;
    const [, kind, id] = /^\/v1\/(prices|subscriptions|payment_intents|billing_portal\/configurations|billing_portal\/sessions)(?:\/([^/]+))?$/.exec(path) ?? [];
    if (kind === "prices" && method === "GET") return { data: [...prices.values()].filter(({ lookup_key }) => query.getAll("lookup_keys[]").includes(lookup_key)) };
    if (kind === "prices") {
      const price = { amount: Number(fields.get("unit_amount")), id: `price_local_${randomUUID()}`, lookup_key: fields.get("lookup_key"), metadata: inside(fields, "metadata"), name: fields.get("product_data[name]"), product: `prod_local_${randomUUID()}` };
      prices.set(price.id, price);
      return price;
    }
    if (kind === "billing_portal/configurations" && method === "GET") return { data: [...portals.values()] };
    if (kind === "billing_portal/configurations") {
      const portal = { id: `bpc_local_${randomUUID()}`, metadata: inside(fields, "metadata") };
      portals.set(portal.id, portal);
      return portal;
    }
    if (kind === "billing_portal/sessions") {
      const subscription = [...subscriptions.values()].findLast(({ customer }) => customer === fields.get("customer"));
      const key = randomUUID();
      portalPages.set(key, { back: fields.get("return_url"), subscription, to: prices.get(fields.get("flow_data[subscription_update_confirm][items][0][price]")) });
      return { url: `${ORIGIN}/manage/${key}` };
    }
    if (kind === "payment_intents") {
      const subscription = subscriptions.get(id.replace("pi_", ""));
      return { id, invoice: subscription ? { created: subscription.current_period_start, subscription: subscription.id } : null };
    }
    const subscription = subscriptions.get(id);
    if (kind !== "subscriptions" || !subscription) return undefined;
    if (method === "DELETE") void endNow(subscription);
    if (method === "POST") void change(subscription, { cancel_at_period_end: fields.get("cancel_at_period_end") === "true" });
    return subscription;
  }

  function api(method, path, query, fields) {
    const plan = plans(method, path, query, fields);
    if (plan) return plan;
    const [, kind, id, action] = /^\/v1\/(checkout\/sessions|identity\/verification_sessions)(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(path) ?? [];
    const all = kind === "checkout/sessions" ? checkouts : verifications;
    if (method === "GET" && kind === "checkout/sessions" && !id) return { data: [...checkouts.values()].filter(({ payment_intent: paidWith }) => paidWith && paidWith === query.get("payment_intent")) };
    if (method === "GET") return all.get(id);
    if (action === "redact") {
      const session = all.get(id);
      if (!session || session.redaction) return undefined;
      return Object.assign(session, { redaction: { status: "processing" }, status: session.status === "verified" ? "verified" : "canceled", url: null, verified_outputs: null });
    }
    if (action === "expire") return Object.assign(all.get(id), { status: "expired", url: null });
    if (kind === "checkout/sessions" && !id) {
      const session = {
        amount_total: prices.get(fields.get("line_items[0][price]"))?.amount ?? Number(fields.get("line_items[0][price_data][unit_amount]")), cancel_url: fields.get("cancel_url"), client_reference_id: fields.get("client_reference_id"), created: seconds(), id: `cs_local_${randomUUID()}`,
        customer: fields.get("customer"), metadata: inside(fields, "metadata"), payment_intent: null, payment_status: "unpaid", status: "open", subscription: null, success_url: null,
      };
      if (fields.get("mode") === "subscription") plansSold.set(session.id, { metadata: inside(fields, "subscription_data[metadata]"), price: prices.get(fields.get("line_items[0][price]")) });
      session.success_url = fields.get("success_url").replace("{CHECKOUT_SESSION_ID}", session.id);
      session.url = `${ORIGIN}/pay/${session.id}`;
      checkouts.set(session.id, session);
      return session;
    }
    if (kind === "identity/verification_sessions" && !id) {
      const session = { id: `vs_local_${randomUUID()}`, last_error: null, return_url: fields.get("return_url"), status: "requires_input", verified_outputs: null };
      session.url = `${ORIGIN}/id/${session.id}`;
      verifications.set(session.id, session);
      return session;
    }
    return undefined;
  }

  const page = (title, body) => `<!doctype html><meta name="viewport" content="width=device-width"><title>${title}</title><style>body{font:16px system-ui;margin:48px auto;max-width:420px;padding:0 16px}button,input{font:inherit;margin:4px 0;padding:10px;width:100%;box-sizing:border-box}</style><h1>${title}</h1><p>This stands in for Stripe on your computer.</p>${body}`;

  const dollars = (cents) => `$${(cents / 100).toFixed(2)}`;

  /** Stripe's own page about a plan, or its question whether to change to `to`. */
  function manage({ back, subscription, to }, how, { goTo, html }) {
    const [item] = subscription.items.data;
    const button = (value, label) => `<button name="how" value="${value}">${label}</button>`;
    if (how) {
      if (how === "cancel") void change(subscription, { cancel_at_period_end: true });
      else if (how === "keep") void change(subscription, { cancel_at_period_end: false });
      else if (how === "card") void change(subscription, { status: "active" });
      else if (prices.has(how)) { item.price = prices.get(how); void change(subscription, {}); }
      goTo(back);
      return;
    }
    const others = [...prices.values()].filter(({ id, metadata }) => metadata.plan && id !== item.price.id);
    html(page(to ? `Change to ${to.name}` : item.price.name, `<form method="post">${to ? button(to.id, "Confirm") : [
      subscription.status === "past_due" ? button("card", "Pay with another card") : "",
      subscription.cancel_at_period_end ? button("keep", "Don't cancel") : button("cancel", "Cancel plan"),
      ...others.map(({ amount, id, name }) => button(id, `Change to ${name}, ${dollars(amount)} a month`)),
    ].join("")}</form><a href="${back}">Back</a>`));
  }

  createServer(async (request, response) => {
    const { pathname, searchParams } = new URL(request.url, ORIGIN);
    let body = "";
    for await (const part of request) body += part;
    const fields = new URLSearchParams(body);
    const html = (text) => response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(text);
    const goTo = (url) => response.writeHead(303, { Location: url }).end();

    if (pathname.startsWith("/v1/")) {
      const key = request.headers["idempotency-key"];
      const answer = (key && once.get(key)) ?? api(request.method, pathname, searchParams, fields);
      if (key && answer) once.set(key, answer);
      response.writeHead(answer ? 200 : 404, { "Content-Type": "application/json" }).end(JSON.stringify(answer ?? { error: { code: "resource_missing" } }));
      return;
    }
    const [, what, id, then] = pathname.split("/");
    if (what === "favicon.ico") { response.writeHead(204).end(); return; }
    if (what === "manage" && portalPages.has(id)) { manage(portalPages.get(id), request.method === "POST" ? fields.get("how") : null, { goTo, html }); return; }
    if (what === "plan" && subscriptions.has(id) && request.method === "POST") {
      const subscription = subscriptions.get(id);
      if (then === "renew") await change(charge(subscription), {});
      if (then === "decline") await change(charge(subscription), { status: "past_due" });
      if (then === "end") await endNow(subscription);
      if (then === "refund") await tell("charge.refunded", { payment_intent: `pi_${subscription.id}`, refunded: true });
      if (then === "dispute") await tell("charge.dispute.created", { payment_intent: `pi_${subscription.id}` });
      response.writeHead(204).end();
      return;
    }
    const session = (what === "pay" ? checkouts : verifications).get(id);
    if (!session) { response.writeHead(404).end("Not here."); return; }
    if (then === "refund" && request.method === "POST") {
      await tell("charge.refunded", { payment_intent: session.payment_intent, refunded: true });
      response.writeHead(204).end();
    } else if (what === "pay" && request.method === "GET") {
      html(page("Pay", `<p><strong>${dollars(session.amount_total)}${plansSold.has(id) ? " every month" : ""}</strong></p><form method="post"><button>Pay</button></form><a href="${session.cancel_url}">Back</a>`));
    } else if (what === "pay") {
      if (session.status === "open") {
        const sold = plansSold.get(id);
        Object.assign(session, { payment_intent: sold ? null : `pi_local_${randomUUID()}`, payment_status: "paid", status: "complete", url: null });
        if (sold) {
          const customer = session.customer ?? `cus_local_${randomUUID()}`;
          const subscription = charge({
            cancel_at: null, cancel_at_period_end: false, created: seconds(), current_period_end: seconds(), customer, id: `sub_local_${randomUUID()}`,
            items: { data: [{ id: `si_local_${randomUUID()}`, price: sold.price }] }, metadata: sold.metadata,
          });
          subscriptions.set(subscription.id, subscription);
          Object.assign(session, { customer, subscription: subscription.id });
          void tell("customer.subscription.created", subscription);
        }
        void tell("checkout.session.completed", session);
      }
      goTo(session.success_url);
    } else if (request.method === "GET") {
      html(page("Show your ID", `<form method="post"><label>First name on the ID<input name="first" required value="MAYA"></label><label>Last name<input name="last" required value="RIVERA"></label><label>Street on the ID<input name="line1"></label><label>Unit on the ID<input name="line2"></label><label>City on the ID<input name="city"></label><label>ZIP on the ID<input name="zip"></label><button name="how" value="verified">Accept this ID</button><button name="how" value="slow">Accept it after ten seconds</button><button name="how" value="document_expired">Refuse: expired</button><button name="how" value="selfie_face_mismatch">Refuse: another face</button></form>`));
    } else {
      const how = fields.get("how");
      const accept = () => {
        const address = fields.get("line1") ? { city: fields.get("city") || null, line1: fields.get("line1"), line2: fields.get("line2") || null, postal_code: fields.get("zip") || null } : null;
        Object.assign(session, { last_error: null, status: "verified", url: null, verified_outputs: { address, first_name: fields.get("first"), last_name: fields.get("last") } });
        return tell("identity.verification_session.verified", session);
      };
      if (how === "verified") void accept();
      else if (how === "slow") {
        Object.assign(session, { last_error: null, status: "processing" });
        void tell("identity.verification_session.processing", session);
        setTimeout(accept, 10_000);
      } else {
        Object.assign(session, { last_error: { code: how }, status: "requires_input" });
        void tell("identity.verification_session.requires_input", session);
      }
      goTo(session.return_url);
    }
  }).on("error", (error) => console.error(`The stand-in for Stripe could not start: ${error.message}`)).listen(PORT, "127.0.0.1");
}
