import { chatParams, chatSettingsInput, threadQuery } from "@liber/validators";
import { route } from "../../../../server/core/route";
import { READ, SETTINGS } from "../../../../server/messaging/limits";
import { changeChat } from "../../../../server/messaging/settings";
import { threadOf } from "../../../../server/messaging/thread";

/** The newest lines, or those `after`, `around` or `before` one, with the deal, the tours, the letter and the read marker as they are now. */
export const GET = route({ limit: READ, name: "GET /api/conversations/[conversationId]", params: chatParams, query: threadQuery }, ({ params, query, user }) =>
  threadOf(user, params.conversationId, query));

/** Mute it, archive it or mark it as unread, for this person only. */
export const PATCH = route({ body: chatSettingsInput, limit: SETTINGS, name: "PATCH /api/conversations/[conversationId]", params: chatParams }, ({ body, params, user }) =>
  changeChat(user.id, params.conversationId, body));
