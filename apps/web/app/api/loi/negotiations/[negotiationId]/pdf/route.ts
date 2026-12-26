import { uuid } from "@liber/validators";
import { z } from "zod";
import { route } from "../../../../../../server/core/route";
import { alignedPdf } from "../../../../../../server/loi/pdf";

/** The agreed terms as a file for one of the two people. 409 NOT_ALIGNED while they still negotiate. */
export const GET = route({
  limit: { max: 20, name: "loi-pdf", per: 60 }, name: "GET /api/loi/negotiations/[negotiationId]/pdf", params: z.object({ negotiationId: uuid }),
}, async ({ params, user }) => {
  const { bytes, name } = await alignedPdf(user.id, params.negotiationId);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename="${name}"`, "Content-Type": "application/pdf", "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, noarchive",
    },
  });
});
