import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { errorResponse } from "../../../server/core/route";
import { getSessionUser } from "../../../server/session";
import { sessionAuth } from "../../../server/supabase";

const headers = { "Cache-Control": "private, no-store" };

/**
 * The signed-in person's own access token, for the realtime socket only. Row-level security still decides
 * which topics it may join, and it runs out within the hour. Browsers never read the session cookie itself.
 */
export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return NextResponse.json({ error: "Not allowed." }, { headers, status: 403 });
  // The token alone would still be good for up to an hour after the login has ended or the account was suspended.
  try {
    const auth = await getSessionUser() && await sessionAuth();
    const session = auth ? (await auth.getSession()).data.session : null;
    if (!session?.access_token || !session.expires_at) return NextResponse.json({ error: "Sign in first." }, { headers, status: 401 });
    return NextResponse.json({ expiresAt: session.expires_at * 1000, token: session.access_token }, { headers });
  } catch (error) {
    unstable_rethrow(error);
    return errorResponse("GET /api/realtime-token", error);
  }
}
