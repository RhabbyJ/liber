import type { NextRequest } from "next/server";
import { errorResponse, privateJson } from "../../../server/core/route";
import { changeByLink } from "../../../server/notify/unsubscribe";

/** Mail programs press "Unsubscribe" here by themselves (RFC 8058): no session, no Origin, and no redirect in the answer. */
export async function POST(request: NextRequest) {
  try {
    await changeByLink(request.nextUrl.searchParams.get("t"), false);
    return privateJson({ ok: true });
  } catch (error) {
    return errorResponse("POST /api/unsubscribe", error);
  }
}

/** The same address opened by a person. Nothing changes by looking at it: mail filters open every link. */
export function GET(request: NextRequest) {
  const token = (request.nextUrl.searchParams.get("t") ?? "").slice(0, 300);
  return new Response(null, { headers: { "Cache-Control": "private, no-store", Location: `/unsubscribe?t=${encodeURIComponent(token)}` }, status: 303 });
}
