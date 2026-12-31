import { packArea } from "../../../lib/areas";
import { areaCatalogue } from "../../../server/areas/catalogue";
import { errorResponse } from "../../../server/core/route";

/** Every place LiberDoor covers, for the search box and the map. Public facts, the same for everybody, so any cache may keep them. */
export async function GET() {
  try {
    const { areas } = await areaCatalogue();
    return Response.json({ areas: areas.map(packArea) }, { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" } });
  } catch (error) {
    return errorResponse("GET /api/areas", error);
  }
}
