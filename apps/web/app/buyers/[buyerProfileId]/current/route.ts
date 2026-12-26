import { rowId } from "@liber/validators";
import { z } from "zod";
import { buyerPage } from "../../../../server/buyers/buyer-page";
import { AppError, notFound } from "../../../../server/core/errors";
import { route } from "../../../../server/core/route";

/** A buyer's page without the page. <CurrentPage> reads it again by itself, because much of it changes while it is open. */
export const GET = route(
  { limit: { max: 1_200, name: "buyer-current", per: 3_600 }, name: "GET /buyers/[buyerProfileId]/current", params: z.object({ buyerProfileId: rowId }) },
  async ({ params, user }) => {
    const page = await buyerPage(user, params.buyerProfileId, { preloads: true });
    if (!page || "blocked" in page) throw notFound();
    // Too many buyers in a day: this one is still there, and so is the page on the screen.
    if (!("buyer" in page)) throw new AppError("FORBIDDEN", "You've opened too many buyers today.");
    return page;
  },
);
