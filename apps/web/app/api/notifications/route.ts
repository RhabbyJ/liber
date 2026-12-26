import { uuid } from "@liber/validators";
import { z } from "zod";
import { route } from "../../../server/core/route";
import { markNotificationsRead, readActivity } from "../../../server/notifications";

const readInput = z.union([
  z.object({ notificationId: z.string().trim().min(1).max(191) }).strict(),
  z.object({ all: z.literal(true) }).strict(),
  z.object({ hrefs: z.array(z.string().max(500).startsWith("/")).min(1).max(30) }).strict(),
]);

/** What the shell shows: unread counts and the newest notifications of the signed-in person. `chat` is the one in front of them. */
export const GET = route({ name: "GET /api/notifications", query: z.object({ chat: uuid.optional() }) }, ({ query, user }) => readActivity(user, query.chat));

export const PATCH = route({ body: readInput, maxBytes: 4_096, name: "PATCH /api/notifications" }, ({ body, user }) => markNotificationsRead(user, body));
