// Must never become a "use server" module: each export would turn into an address that anybody can call.
import "server-only";
import { supportEmail } from "../account/support";
import { redactErrorMessage } from "../error-summary";
import { configuredSiteOrigin } from "../site-origin";

export type Sender =
  | { from: string; key: string; kind: "RESEND"; origin: string; replyTo?: string }
  /** Nothing leaves a developer's computer: there, mail only counts as sent. */
  | { kind: "PRETEND"; origin: string; replyTo?: string }
  | { kind: "MISSING"; missing: string[] };

export type OutgoingMail = { headers: Record<string, string>; html: string; subject: string; text: string; to: string };

export type Delivery =
  /** They took it. */
  | { id: string | null; state: "SENT" }
  /** This one will never go through: it is about the address or the mail itself. */
  | { reason: string; state: "REFUSED" }
  /** They could not take it now. */
  | { reason: string; state: "FAILED" }
  /** None will go through until somebody does something: the key, the sender's domain, the plan. */
  | { reason: string; state: "BLOCKED" }
  /** Too many at once. */
  | { reason: string; state: "BUSY" };

const TIMEOUT_MS = 10_000;

export function mailSender(env: Readonly<Record<string, string | undefined>> = process.env): Sender {
  const origin = configuredSiteOrigin();
  const replyTo = supportEmail(env) ?? undefined;
  if (env.NODE_ENV !== "production") return { kind: "PRETEND", origin: origin ?? "http://localhost:3000", replyTo };
  const [key, from] = [env.RESEND_API_KEY?.trim(), env.RESEND_FROM_EMAIL?.trim()];
  if (key && from && origin) return { from, key, kind: "RESEND", origin, replyTo };
  return { kind: "MISSING", missing: [...(key ? [] : ["RESEND_API_KEY"]), ...(from ? [] : ["RESEND_FROM_EMAIL"]), ...(origin ? [] : ["SITE_URL"])] };
}

/** Addresses that cannot exist (RFC 2606), as test and demo accounts have. Sending to them only harms the sender's name. */
export const isMadeUp = (address: string) => /@(?:.+\.)?(?:example\.(?:com|net|org)|example|invalid|localhost|test)$/i.test(address);

/** Hands one mail over. The same `once` again is the same mail: Resend sends it one time only. */
export async function deliver(sender: Extract<Sender, { kind: "PRETEND" | "RESEND" }>, mail: OutgoingMail, once: string): Promise<Delivery> {
  if (sender.kind === "PRETEND") return { id: once, state: "SENT" };
  try {
    const response = await fetch("https://api.resend.com/emails", {
      body: JSON.stringify({
        from: sender.from, headers: mail.headers, html: mail.html, reply_to: sender.replyTo, subject: mail.subject, text: mail.text, to: [mail.to],
      }),
      headers: { Authorization: `Bearer ${sender.key}`, "Content-Type": "application/json", "Idempotency-Key": once },
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = await response.json().catch(() => ({})) as { id?: unknown; message?: unknown; name?: unknown };
    if (response.ok) return { id: typeof answer.id === "string" ? answer.id : null, state: "SENT" };
    return verdict(response.status, String(answer.name ?? ""), String(answer.message ?? ""));
  } catch {
    return { reason: "Resend did not answer.", state: "FAILED" };
  }
}

/** What an answer other than "sent" means for this mail and for the ones behind it. */
export function verdict(status: number, name: string, message: string): Delivery {
  const reason = `Resend: ${redactErrorMessage(message) || `error ${status}`}`;
  // An earlier attempt went through and only its answer got lost.
  if (name === "invalid_idempotent_request") return { id: null, state: "SENT" };
  if (status === 401 || status === 403 || name === "invalid_from_address" || name.endsWith("quota_exceeded")) return { reason, state: "BLOCKED" };
  if (status === 429) return { reason, state: "BUSY" };
  if (status === 408 || status === 409 || status >= 500) return { reason, state: "FAILED" };
  return { reason, state: "REFUSED" };
}
