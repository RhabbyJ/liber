import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { AppError } from "../../../../server/core/errors";
import { parseInput } from "../../../../server/core/input";
import { errorResponse, privateJson } from "../../../../server/core/route";
import { isRequestSameOrigin } from "../../../../server/request-origin";
import { readBoundedJson } from "../../../../server/request-body";
import { limitAddresses, limitSearches } from "../../../../server/search/limits";
import { placeOfAddress, placeOfPosition } from "../../../../server/search/places";
import { getSessionUser } from "../../../../server/session";

const input = z.union([
  z.object({ text: z.string().trim().min(1).max(160) }),
  z.object({ at: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }) }),
]);

/** Which place a street address lies in, or somebody's position. Sent as a body, so nobody's whereabouts end up in a log. */
export async function POST(request: NextRequest) {
  try {
    if (!isRequestSameOrigin(request)) throw new AppError("FORBIDDEN", "This request came from another site.");
    const viewer = await getSessionUser();
    const asked = parseInput(input, await readBoundedJson(request, 2_048));
    const who = { headers: request.headers, viewer };
    if ("at" in asked) {
      await limitSearches(who);
      return privateJson(await placeOfPosition(asked.at));
    }
    await limitAddresses(who);
    return privateJson(await placeOfAddress(asked.text, { guest: !viewer }));
  } catch (error) {
    unstable_rethrow(error);
    return errorResponse("POST /api/search/place", error);
  }
}
