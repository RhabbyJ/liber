import { chatParams, messageInput } from "@liber/validators";
import { route } from "../../../../../server/core/route";
import { countMessage, SEND } from "../../../../../server/messaging/limits";
import { sendMessage } from "../../../../../server/messaging/messages";

/** Sends a message. A buyer's first one accepts the invite. */
export const POST = route({ body: messageInput, limit: SEND, name: "POST /api/conversations/[conversationId]/messages", params: chatParams }, async ({ body, params, user }) => {
  await countMessage(user.id, params.conversationId);
  return { line: await sendMessage(user.id, params.conversationId, body) };
});
