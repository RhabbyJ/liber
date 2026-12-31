import { supabaseOrigins } from "./csp-origins.mjs";

/** `secure`: the page itself came over https. The built site at a local address does not, and Chrome and Safari would then ask it for https too. */
export function contentSecurityPolicy({ nonce, production, secure, supabaseUrl }) {
  const { supabaseHttpOrigin, supabaseRealtimeOrigin } = supabaseOrigins(supabaseUrl);
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "child-src blob:",
    ["connect-src 'self'", supabaseHttpOrigin, supabaseRealtimeOrigin,
      "https://*.tiles.mapbox.com https://api.mapbox.com https://events.mapbox.com"].filter(Boolean).join(" "),
    "font-src 'self' data:",
    // Until the scripts have loaded the browser sends a form by itself, and one of them leads to Stripe.
    "form-action 'self' https://billing.stripe.com https://checkout.stripe.com https://verify.stripe.com",
    "frame-ancestors 'none'",
    ["img-src 'self' data: blob:", supabaseHttpOrigin, "https://api.mapbox.com"].filter(Boolean).join(" "),
    "object-src 'none'",
    // Nonces authorize framework bootstrap scripts. Untrusted inline scripts stay blocked.
    nonce
      ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${production ? "" : " 'unsafe-eval'"}`
      : "script-src 'none'",
    // Mapbox and React use inline style attributes; script execution remains nonce-bound.
    "style-src 'self' 'unsafe-inline' https://api.mapbox.com",
    ...(secure ? ["upgrade-insecure-requests"] : []),
    "worker-src 'self' blob:",
  ].join("; ");
}
