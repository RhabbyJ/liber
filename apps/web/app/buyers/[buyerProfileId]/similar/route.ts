import { rowId } from "@liber/validators";
import { z } from "zod";
import { similarBuyers } from "../../../../server/buyers/similar";
import { notFound } from "../../../../server/core/errors";
import { route } from "../../../../server/core/route";

/** Others who look for the same. The page asks for them once somebody gets to its end, so one that is only loaded ahead shows nobody. */
export const GET = route(
  {
    limit: { max: 600, name: "buyer-similar", per: 3_600 }, name: "GET /buyers/[buyerProfileId]/similar",
    params: z.object({ buyerProfileId: rowId }), query: z.object({ home: rowId.optional() }),
  },
  async ({ params, query, user }) => {
    const buyers = await similarBuyers(user, params.buyerProfileId, query.home);
    if (!buyers) throw notFound();
    return { buyers };
  },
);
