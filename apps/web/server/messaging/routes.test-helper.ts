// For *.database.test.ts files: the routes of conversations and tours as a person's browser calls them.
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import * as chat from "../../app/api/conversations/[conversationId]/route";
import * as messages from "../../app/api/conversations/[conversationId]/messages/route";
import * as read from "../../app/api/conversations/[conversationId]/read/route";
import * as tour from "../../app/api/conversations/[conversationId]/tours/[tourId]/route";
import * as calendar from "../../app/api/conversations/[conversationId]/tours/[tourId]/calendar/route";
import * as tours from "../../app/api/conversations/[conversationId]/tours/route";
import * as list from "../../app/api/conversations/route";
import type { Chat, ChatPage, Line, Thread } from "../../components/messaging/chat";
import { tourDays } from "../../lib/tour-times";
import type { Tx } from "../core/db";
import { as, waitingDeal } from "../test/database";

type Handler = (request: NextRequest, segment: { params: Promise<unknown> }) => Promise<Response>;
type Answer<T> = { json: T & { code?: string; error?: string }; status: number; text: string };

async function call<T>(userId: string, handler: Handler, path: string, { body, method = body === undefined ? "GET" : "POST", ...params }: Record<string, unknown> = {}): Promise<Answer<T>> {
  const request = new NextRequest(`http://localhost${path}`, {
    method: method as string, headers: { origin: "http://localhost", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const response = await as(userId, () => handler(request, { params: Promise.resolve(params) }));
  const text = await response.text();
  return { json: (response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null) as Answer<T>["json"], status: response.status, text };
}

/** Everything one person can ask. Every call answers with the raw status and JSON. */
export function browserOf(userId: string) {
  const at = (conversationId: string, rest = "") => `/api/conversations/${conversationId}${rest}`;
  return {
    answer: (conversationId: string, tourId: string, body: unknown) => call(userId, tour.POST, at(conversationId, `/tours/${tourId}`), { body, conversationId, tourId }),
    calendar: (conversationId: string, tourId: string) => call(userId, calendar.GET, at(conversationId, `/tours/${tourId}/calendar`), { conversationId, tourId }),
    change: (conversationId: string, body: unknown) => call(userId, chat.PATCH, at(conversationId), { body, conversationId, method: "PATCH" }),
    list: (query = "") => call<ChatPage>(userId, list.GET, `/api/conversations?${query}`),
    open: (conversationId: string, query = "") => call<Thread>(userId, chat.GET, `${at(conversationId)}?${query}`, { conversationId }),
    propose: (conversationId: string, times: string[], more: Record<string, unknown> = {}) =>
      call<{ id: string }>(userId, tours.POST, at(conversationId, "/tours"), { body: { clientActionId: randomUUID(), minutes: 30, times, ...more }, conversationId }),
    read: (conversationId: string, seq: number) => call(userId, read.POST, at(conversationId, "/read"), { body: { seq }, conversationId }),
    say: (conversationId: string, body: string, clientMessageId: string = randomUUID()) =>
      call<{ line: Line }>(userId, messages.POST, at(conversationId, "/messages"), { body: { body, clientMessageId }, conversationId }),
    send: (conversationId: string, body: unknown) => call<{ line: Line }>(userId, messages.POST, at(conversationId, "/messages"), { body, conversationId }),
    tours: (conversationId: string) => call<{ busy: unknown[]; chat: Chat }>(userId, tours.GET, at(conversationId, "/tours"), { conversationId }),
  };
}

/** An invite the buyer has answered with one message, and the browsers of both. */
export async function openDeal(tx: Tx) {
  const deal = await waitingDeal(tx);
  const [buying, selling] = [browserOf(deal.buyerId), browserOf(deal.sellerId)];
  await buying.say(deal.conversationId, "Hi Nora, I'd love to see it.");
  return { ...deal, buying, selling };
}

/** What a clock in Los Angeles shows in some days: "2026-12-26T10:00". */
export const inDays = (days: number, clock: string) => `${tourDays(new Date(), days + 1).at(-1)}T${clock}`;
