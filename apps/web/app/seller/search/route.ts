import { NextResponse, type NextRequest } from "next/server";
import { fromOldAddress } from "../../../lib/search-old-address";
import { requestUrl } from "../../../server/request-origin";

/** The search had its own page here once. */
export function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const asked = Object.fromEntries([...new Set(searchParams.keys())].map((name) => [name, searchParams.getAll(name)]));
  return NextResponse.redirect(requestUrl(request, fromOldAddress(asked)), 308);
}
