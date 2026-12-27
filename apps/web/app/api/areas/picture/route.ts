import { pictureOf } from "../../../../server/areas/picture";
import { errorResponse, privateJson } from "../../../../server/core/route";

/**
 * The places a buyer wants, seen from above: `?of=pasadena,altadena`. Leads on to Mapbox, whose terms do not let us keep
 * the picture itself. Where that is stays the same for days, so browsers and Vercel ask once.
 */
export async function GET(request: Request) {
  try {
    const slugs = (new URL(request.url).searchParams.get("of") ?? "").split(",").filter(Boolean);
    const address = await pictureOf(slugs);
    if (!address) return privateJson({ code: "NOT_FOUND", error: "There is no such picture." }, 404);
    return new Response(null, { headers: { "Cache-Control": "public, max-age=86400, s-maxage=604800", Location: address }, status: 307 });
  } catch (error) {
    return errorResponse("GET /api/areas/picture", error);
  }
}
