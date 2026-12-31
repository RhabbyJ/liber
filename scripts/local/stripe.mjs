// A stand-in for Stripe on this computer: the few answers server/payments/stripe.ts asks for, a page to "pay" on and one to
// "show an ID" on, and the signed messages to the site. A POST to /pay/<id>/refund gives the money back. No money, no ID and no real Stripe account is near it.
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

  async function tell(type, object) {
    const text = JSON.stringify({ data: { object }, type });
    const at = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", WEBHOOK_SECRET).update(`${at}.${text}`).digest("hex");
    const answer = await fetch(`${siteUrl}/api/stripe/webhook`, { body: text, headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${at},v1=${signature}` }, method: "POST" }).catch(() => null);
    if (!answer?.ok) console.error(`The site did not take ${type}: ${answer?.status ?? "no answer"}.`);
  }

  function api(method, path, fields) {
    const [, kind, id, action] = /^\/v1\/(checkout\/sessions|identity\/verification_sessions)(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(path) ?? [];
    const all = kind === "checkout/sessions" ? checkouts : verifications;
    if (method === "GET") return all.get(id);
    if (action === "expire") return Object.assign(all.get(id), { status: "expired", url: null });
    if (kind === "checkout/sessions" && !id) {
      const session = {
        amount_total: Number(fields.get("line_items[0][price_data][unit_amount]")), cancel_url: fields.get("cancel_url"), client_reference_id: fields.get("client_reference_id"), created: Math.floor(Date.now() / 1000), id: `cs_local_${randomUUID()}`,
        metadata: Object.fromEntries([...fields].flatMap(([name, value]) => { const key = /^metadata\[(\w+)\]$/.exec(name)?.[1]; return key ? [[key, value]] : []; })),
        payment_intent: null, payment_status: "unpaid", status: "open", success_url: null,
      };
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

  createServer(async (request, response) => {
    const { pathname } = new URL(request.url, ORIGIN);
    let body = "";
    for await (const part of request) body += part;
    const fields = new URLSearchParams(body);
    const html = (text) => response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(text);
    const goTo = (url) => response.writeHead(303, { Location: url }).end();

    if (pathname.startsWith("/v1/")) {
      const key = request.headers["idempotency-key"];
      const answer = (key && once.get(key)) ?? api(request.method, pathname, fields);
      if (key && answer) once.set(key, answer);
      response.writeHead(answer ? 200 : 404, { "Content-Type": "application/json" }).end(JSON.stringify(answer ?? { error: { code: "resource_missing" } }));
      return;
    }
    const [, what, id, then] = pathname.split("/");
    const session = (what === "pay" ? checkouts : verifications).get(id);
    if (what === "favicon.ico") { response.writeHead(204).end(); return; }
    if (!session) { response.writeHead(404).end("Not here."); return; }
    if (then === "refund" && request.method === "POST") {
      await tell("charge.refunded", { payment_intent: session.payment_intent, refunded: true });
      response.writeHead(204).end();
    } else if (what === "pay" && request.method === "GET") {
      html(page("Pay", `<p><strong>$${(session.amount_total / 100).toFixed(2)}</strong></p><form method="post"><button>Pay</button></form><a href="${session.cancel_url}">Back</a>`));
    } else if (what === "pay") {
      if (session.status === "open") {
        Object.assign(session, { payment_intent: `pi_local_${randomUUID()}`, payment_status: "paid", status: "complete", url: null });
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
