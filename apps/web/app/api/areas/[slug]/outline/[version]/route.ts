import { areaSlug } from "@liber/validators";
import { outlineOf } from "../../../../../../server/areas/outline";
import { errorResponse, privateJson } from "../../../../../../server/core/route";

/** The outline of a place as GeoJSON. The version is in the address, so it is asked for once and then kept. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; version: string }> }) {
  try {
    const { slug, version } = await params;
    const outline = areaSlug.safeParse(slug).success && /^[0-9a-f]{12}$/.test(version) ? await outlineOf(slug, version) : null;
    if (!outline) return privateJson({ code: "NOT_FOUND", error: "There is no such outline." }, 404);
    return new Response(outline, { headers: { "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable", "Content-Type": "application/geo+json" } });
  } catch (error) {
    return errorResponse("GET /api/areas/[slug]/outline/[version]", error);
  }
}
