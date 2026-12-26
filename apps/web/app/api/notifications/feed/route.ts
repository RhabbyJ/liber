import { z } from "zod";
import { route } from "../../../../server/core/route";
import { readNotificationPage } from "../../../../server/notifications";

const pageQuery = z.object({ before: z.string().max(140).optional(), show: z.enum(["all", "unread"]).optional() });

/** Older notifications of the signed-in person: `before` is the `next` of the page above. */
export const GET = route({ name: "GET /api/notifications/feed", query: pageQuery }, ({ query, user }) =>
  readNotificationPage(user, { before: query.before, unreadOnly: query.show === "unread" }));
