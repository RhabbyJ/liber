import { plainText, rowId } from "@liber/validators";
import { z } from "zod";
import { route } from "../../../../server/core/route";
import { changeMarks } from "../../../../server/search/marks";

const change = z.object({
  asOf: z.iso.datetime().optional(),
  mark: z.enum(["HIDDEN", "NONE", "SAVED"]).optional(),
  note: z.union([z.null(), plainText(500)]).optional(),
  over: z.array(z.string().max(1_000)).max(5).optional(),
  since: z.iso.datetime().optional(),
  viewed: z.literal(true).optional(),
});

/** What a seller does with a buyer. A route and not an action: the browser must be able to send it while a page closes. Answers with the marks as they are now. */
export const POST = route(
  { body: change, limit: { max: 1_500, name: "buyer-marks", per: 3_600 }, name: "POST /buyers/[buyerProfileId]/marks", params: z.object({ buyerProfileId: rowId }) },
  ({ body, params, user }) => changeMarks(user, params.buyerProfileId, body),
);
