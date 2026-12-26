import { tourAnswer, tourParams } from "@liber/validators";
import { route } from "../../../../../../server/core/route";
import { SEND } from "../../../../../../server/messaging/limits";
import { answerTour } from "../../../../../../server/tours/tours";

/** Accepts one of the times, says that none works, or takes back what stands. */
export const POST = route({ body: tourAnswer, limit: SEND, name: "POST /api/conversations/[conversationId]/tours/[tourId]", params: tourParams }, ({ body, params, user }) =>
  answerTour(user.id, params, body));
