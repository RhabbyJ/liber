import { chatParams, tourInput } from "@liber/validators";
import { route } from "../../../../../server/core/route";
import { myChat } from "../../../../../server/messaging/chats";
import { countMessage, READ, SEND } from "../../../../../server/messaging/limits";
import { busyTimes, proposeTour } from "../../../../../server/tours/tours";

/** What somebody choosing times wants to know: with whom, for which home, what is agreed already, and their other tours. */
export const GET = route({ limit: READ, name: "GET /api/conversations/[conversationId]/tours", params: chatParams }, async ({ params: { conversationId }, user }) => {
  const [{ chat }, busy] = await Promise.all([myChat(user.id, conversationId), busyTimes(user.id)]);
  return { busy: busy.filter((tour) => tour.conversationId !== conversationId).map(({ at, minutes, name }) => ({ at, minutes, name })), chat };
});

/** Offers up to three times. For a buyer who has not answered the invite yet, this accepts it. */
export const POST = route({ body: tourInput, limit: SEND, name: "POST /api/conversations/[conversationId]/tours", params: chatParams }, async ({ body, params: { conversationId }, user }) => {
  await countMessage(user.id, conversationId);
  return { id: await proposeTour(user.id, conversationId, body) };
});
