import { chatListQuery } from "@liber/validators";
import { route } from "../../../server/core/route";
import { chatPage, chatsOf } from "../../../server/messaging/chats";
import { READ } from "../../../server/messaging/limits";

/** My chats, a page at a time, or only those with these `ids`, when something has changed in them. */
export const GET = route({ limit: READ, name: "GET /api/conversations", query: chatListQuery }, async ({ query: { ids, ...page }, user }) =>
  (ids ? { at: new Date().toISOString(), rows: [...(await chatsOf(user.id, ids)).values()] } : chatPage(user.id, page)));
