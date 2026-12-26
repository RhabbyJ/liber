import { chatParams, readInput } from "@liber/validators";
import { route } from "../../../../../server/core/route";
import { READ } from "../../../../../server/messaging/limits";
import { markRead } from "../../../../../server/messaging/settings";

/** Everything up to `seq` has been on this person's screen. Answers since when this is known, so that the page can tell which of the others are older. */
export const POST = route({ body: readInput, limit: { ...READ, name: "chat-seen" }, name: "POST /api/conversations/[conversationId]/read", params: chatParams }, async ({ body, params, user }) => {
  await markRead(user.id, params.conversationId, body.seq);
  return { at: new Date().toISOString() };
});
