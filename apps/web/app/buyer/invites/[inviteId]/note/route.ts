import { plainText, rowId } from "@liber/validators";
import { z } from "zod";
import { route } from "../../../../../server/core/route";
import { noteHome } from "../../../../../server/invites/note";

const change = z.object({ note: z.union([z.null(), plainText(500)]), over: z.array(z.string().max(1_000)).max(5) });

/** What a buyer writes down about a home. A route like the one for a seller's marks: the browser must be able to send it while a page closes. */
export const POST = route(
  { body: change, limit: { max: 1_500, name: "home-note", per: 3_600 }, name: "POST /buyer/invites/[inviteId]/note", params: z.object({ inviteId: rowId }), role: "BUYER" },
  ({ body, params, user }) => noteHome(user.id, params.inviteId, body),
);
