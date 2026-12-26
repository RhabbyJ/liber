import { NextResponse, type NextRequest } from "next/server";
import { hasLoggedIn } from "../../../server/account/notes";

/**
 * Our own pages send somebody here who has to log in before they can be shown, for example because their session has
 * ended on another device. Next.js would open the login over the page that cannot be shown. An answer without a page
 * makes it load this address as a new document instead, which also takes everything of the old session out of the window.
 */
export function GET({ cookies, headers: asked, nextUrl: { searchParams } }: NextRequest) {
  const headers = { "Cache-Control": "private, no-store" };
  if (asked.get("sec-fetch-dest") === "empty") return new NextResponse(null, { headers, status: 204 });
  // `tab`: a link in an open tab of somebody who is not logged in. Perhaps they never were, on a page that a mail led to.
  const why = searchParams.get("why") ?? "ended";
  const said = why !== "tab" ? why : hasLoggedIn(cookies) ? "ended" : null;
  const next = searchParams.get("next");
  const login = new URLSearchParams({ ...(said ? { why: said } : {}), ...(next ? { next } : {}) });
  return new NextResponse(null, { headers: { ...headers, Location: `/login${login.size ? `?${login}` : ""}` }, status: 307 });
}
