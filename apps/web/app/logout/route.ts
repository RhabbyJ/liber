import { NextResponse, type NextRequest } from "next/server";
import { loginFor } from "../../lib/login-link";
import { safeInternalPath } from "../../lib/redirect";
import { logOut } from "../../server/account/door";
import { flash } from "../../server/core/flash";
import { reportError } from "../../server/core/report";
import { privateJson } from "../../server/core/route";
import { isRequestSameOrigin, requestUrl } from "../../server/request-origin";

/**
 * Logs this device out, whatever else goes wrong. Only our own pages may ask for it. A form with `next` comes from
 * somebody who goes on there with another account.
 */
export async function POST(request: NextRequest) {
  if (!isRequestSameOrigin(request)) return privateJson({ code: "FORBIDDEN", error: "This request came from another site." }, 403);
  const form = await request.formData().catch(() => null);
  const next = safeInternalPath(form?.get("next"), "");
  await logOut().catch((error) => reportError("Logging out.", error));
  if (!next) await flash(form?.get("closed") ? "Your account is closed." : "You're logged out.");
  const response = NextResponse.redirect(requestUrl(request, next ? loginFor(next) : "/"), 303);
  response.headers.set("Cache-Control", "private, no-store");
  // Unsent messages and drafts are kept in the browser. They must not wait there for the next person.
  response.headers.set("Clear-Site-Data", '"storage"');
  for (const { name } of request.cookies.getAll()) if (name.startsWith("sb-")) response.cookies.delete(name);
  return response;
}

/** Typed, or kept as a bookmark. It logs nobody out: any page of another site can make a browser ask for an address. */
export const GET = (request: NextRequest) => NextResponse.redirect(requestUrl(request, "/"), 307);
