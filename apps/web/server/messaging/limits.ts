import { limit, type Limit } from "../core/limit";

// Every try counts, also one that is refused, so nobody can keep knocking.
export const SEND: Limit = { max: 20, name: "message", per: 60 };
const IN_ONE_CHAT: Limit = { max: 120, name: "message-chat", per: 3_600 };
const IN_A_DAY: Limit = { max: 500, name: "message-day", per: 86_400 };

/** The slower limits for a message, or for tour times, which can carry a note and count as one. */
export async function countMessage(userId: string, conversationId: string) {
  await Promise.all([limit(IN_ONE_CHAT, `${userId}:${conversationId}`), limit(IN_A_DAY, userId)]);
}

export const READ: Limit = { max: 240, name: "chat-read", per: 60 };
export const SETTINGS: Limit = { max: 120, name: "chat-settings", per: 3_600 };
export const ENDING: Limit = { max: 60, name: "chat-end", per: 3_600 };
export const REPORT: Limit = { max: 20, name: "message-report", per: 86_400 };
