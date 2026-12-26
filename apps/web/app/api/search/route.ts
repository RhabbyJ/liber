import { areaSlug, readSearch } from "@liber/validators";
import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { samePersonAsRequest } from "../../../server/core/person";
import { errorResponse, privateJson } from "../../../server/core/route";
import { searchDemand } from "../../../server/search/demand";
import { limitSearches } from "../../../server/search/limits";
import { getSessionUser } from "../../../server/session";

/** The most places one pin stands for at the zoom where it opens a list. */
const MOST_PLACES = 60;

/**
 * The search as JSON, for everybody: the page's own address, and `list=1` when the pins stay the same, or `at=<slug>,…`
 * for the buyers of one pin. Guests may ask too, so it is written by hand instead of with route().
 */
export async function GET(request: NextRequest) {
  try {
    const viewer = await getSessionUser();
    if (viewer) samePersonAsRequest(viewer.id, request.headers);
    await limitSearches({ headers: request.headers, viewer });
    const params = request.nextUrl.searchParams;
    const at = params.get("at")?.slice(0, 5_000).split(",").filter((slug) => areaSlug.safeParse(slug).success).slice(0, MOST_PLACES);
    return privateJson(await searchDemand(viewer, readSearch(params).query, { at, withPins: !params.has("list") }));
  } catch (error) {
    unstable_rethrow(error);
    return errorResponse("GET /api/search", error);
  }
}
