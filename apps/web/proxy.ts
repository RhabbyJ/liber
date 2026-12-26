import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "./config/content-security-policy.mjs";
import { isPrivatePage } from "./lib/private-page";
import { authOf, isAuthOutage } from "./server/auth-client";

/**
 * Runs before every page: gives it a fresh security policy, renews a session that is about to end, and sends people
 * who are clearly signed out to the login page. The pages still check for themselves who is asking.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const personal = isPrivatePage(pathname);
  // Routes under /api do their own checks, and the public map data is cacheable.
  if (pathname === "/api" || pathname.startsWith("/api/")) return NextResponse.next();

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy({
    nonce, production: process.env.NODE_ENV === "production", secure: request.nextUrl.protocol === "https:", supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  });
  // Set here, so a nonce sent by the visitor never reaches the page.
  request.headers.set("x-nonce", nonce);
  request.headers.set("Content-Security-Policy", policy);

  const session = await renewSession(request);
  // A server action answers for itself, next to what was typed. A redirect would look like a lost connection to it.
  const action = request.method === "POST" && request.headers.has("next-action");
  const page = action && request.headers.has("x-action-forwarded") ? withoutBrackets(pathname) : pathname;
  if (page !== pathname) {
    const address = request.nextUrl.clone();
    address.pathname = page;
    return secured(withCookiesOf(session.response, NextResponse.rewrite(address, { request })), policy, personal);
  }
  if (session.state === "signed-out" && personal && !action) {
    const login = request.nextUrl.clone();
    const next = pathname + withoutFlightParameter(search);
    // A link in an open page asks for the data of the next one only. The page it stands in was somebody's, so it goes, too.
    const isLink = request.headers.get("sec-fetch-dest") === "empty";
    login.pathname = isLink ? "/login/again" : "/login";
    login.search = `?${isLink ? "why=tab&" : ""}next=${encodeURIComponent(next)}`;
    return secured(withCookiesOf(session.response, NextResponse.redirect(login, request.method === "POST" ? 303 : 307)), policy, personal);
  }
  return secured(session.response, policy, personal);
}

/**
 * An action can be sent from a page that does not know it: "Undo" in a message that came along, or a change that still
 * waited when somebody went elsewhere. Next.js (16.4) hands it on to a page that does, but by that page's own name, such as
 * "/seller/properties/[propertyId]/edit" or "/(.)buyers/[id]", and then finds no value for the brackets. The page is not
 * drawn then, so anything will do. The action checks who is asking, as always.
 */
function withoutBrackets(pathname: string) {
  return pathname.replace(/\/(?:\(\.+\))+/g, "/").replace(/(?:\[|%5B)+(?:\.{3})?([^\]/%]+)(?:\]|%5D)+/gi, "$1");
}

function withCookiesOf(from: NextResponse, to: NextResponse) {
  for (const cookie of from.cookies.getAll()) to.cookies.set(cookie);
  return to;
}

function secured(response: NextResponse, policy: string, personal: boolean) {
  response.headers.set("Content-Security-Policy", policy);
  // A page and its nonce belong to one person and one request.
  response.headers.set("Cache-Control", "private, no-store");
  if (personal) response.headers.set("X-Robots-Tag", "noindex, noarchive");
  return response;
}

/** Checks the token on this computer; only a token about to end costs a call to Supabase. */
async function renewSession(request: NextRequest): Promise<{ response: NextResponse; state: "signed-in" | "signed-out" | "unknown" }> {
  let response = NextResponse.next({ request });
  const auth = authOf(request.headers, {
    getAll: () => request.cookies.getAll(),
    setAll(changes) {
      for (const { name, value } of changes) request.cookies.set(name, value);
      response = NextResponse.next({ request });
      for (const { name, options, value } of changes) response.cookies.set(name, value, options);
    },
  });
  if (!auth) return { response, state: "signed-out" };
  const { data, error } = await auth.getClaims();
  return { response, state: error && isAuthOutage(error) ? "unknown" : !error && data?.claims.sub ? "signed-in" : "signed-out" };
}

/** Next.js adds this to its own requests for page data; it does not belong in an address. */
function withoutFlightParameter(search: string) {
  const parameters = new URLSearchParams(search);
  parameters.delete("_rsc");
  return parameters.size ? `?${parameters}` : "";
}

export const config = {
  // Everything but our own files, named one by one: a page whose address only looks like a picture is still a page.
  matcher: ["/((?!_next/static/|_next/image$|images/|(?:apple-icon\\.png|favicon\\.ico|icon\\.svg|manifest\\.webmanifest|opengraph-image\\.jpg|robots\\.txt|sitemap\\.xml)$).*)"],
};
