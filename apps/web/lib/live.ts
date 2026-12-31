import { useSyncExternalStore } from "react";
import { safeInternalPath } from "./redirect";

/** One notification as the browser sees it: display text and the server's own link. */
export type NotificationItem = {
  actionLabel: string;
  body: string;
  createdAt: string;
  href: string;
  id: string;
  read: boolean;
  title: string;
  type: string;
};

/** What the shell shows about this person right now. */
export type Live = {
  /** For admins: decisions somebody is waiting for. */
  adminWork: number;
  /** When the server read all this, by the clock of the database, in milliseconds. */
  at: number;
  /** The newest of the unread chats, and with whom. */
  newestChat: { id: string; name: string } | null;
  /** The newest few, for the bell. */
  recent: NotificationItem[];
  unreadConversations: number;
  unreadNotifications: number;
  /** For sellers: chats in which a buyer waits for a tour time, an answer or a letter back. */
  waitingBuyers: number;
  /** For buyers: invites that run out unless they answer. */
  waitingInvites: number;
};

/**
 * Something changed on the server for this person. Ids only: whoever listens fetches the rest. Three kinds come from here:
 * "connected", the live connection is there again, and "missed", something is new and nobody announced it, can be about
 * anything. "lost" says that from now on one has to ask.
 */
export type LiveHint = { conversationId?: string; kind: string; /** The line of the chat it is about, when there is one. */ seq?: number };

const EMPTY: Live = { adminWork: 0, at: 0, newestChat: null, recent: [], unreadConversations: 0, unreadNotifications: 0, waitingBuyers: 0, waitingInvites: 0 };
let live = EMPTY;
let connected = false;
let refresh: (() => void) | null = null;
const listeners = new Set<() => void>();
const hintListeners = new Set<(hint: LiveHint) => void>();

export function publishLive(next: Live | null) {
  live = next ?? EMPTY;
  for (const listener of listeners) listener();
}

export function currentLive() {
  return live;
}

export function useLive() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, currentLive, () => EMPTY);
}

/** Read the counts again now: this tab just read a message or a notification. */
export function refreshLive() {
  refresh?.();
}

export function onRefreshLive(handler: (() => void) | null) {
  refresh = handler;
}

/** Hears about changes the moment they happen, while `liveConnected()`; otherwise poll. */
export function onLiveHint(listener: (hint: LiveHint) => void) {
  hintListeners.add(listener);
  return () => { hintListeners.delete(listener); };
}

export function sendLiveHint(hint: LiveHint) {
  for (const listener of hintListeners) listener(hint);
}

export function liveConnected() {
  return connected;
}

export function setLiveConnected(value: boolean) {
  connected = value;
}

/** A response is only used when every part has the shape the shell renders. */
export function parseLive(value: unknown): Live | null {
  if (!value || typeof value !== "object") return null;
  const { adminWork, at, newestChat, recent, unreadConversations, unreadNotifications, waitingBuyers, waitingInvites } = value as Partial<Live>;
  if (!isCount(at) || !isCount(adminWork) || !isCount(unreadConversations) || !isCount(unreadNotifications) || !isCount(waitingBuyers) || !isCount(waitingInvites)) return null;
  if (newestChat !== null && !(typeof newestChat?.id === "string" && typeof newestChat.name === "string")) return null;
  if (!Array.isArray(recent) || !recent.every(isNotificationItem)) return null;
  return { adminWork, at, newestChat, recent, unreadConversations, unreadNotifications, waitingBuyers, waitingInvites };
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isNotificationItem(value: unknown): value is NotificationItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<NotificationItem>;
  return [item.id, item.title, item.body, item.type, item.actionLabel, item.createdAt].every((text) => typeof text === "string")
    && typeof item.read === "boolean" && Number.isFinite(Date.parse(item.createdAt!)) && safeInternalPath(item.href) !== "";
}

/** Whether the later counts tell of something that a page could show. */
export function hasNews(before: Live, after: Live) {
  const counts = ["adminWork", "unreadConversations", "waitingBuyers", "waitingInvites"] as const;
  return arrivals(before, after).length > 0 || counts.some((count) => after[count] > before[count]);
}

/** Unread notifications that were not there before, newest first. */
export function arrivals(before: Live, after: Live) {
  const newest = before.recent.reduce((latest, item) => Math.max(latest, Date.parse(item.createdAt)), 0);
  const known = new Set(before.recent.map((item) => item.id));
  return after.recent.filter((item) => !item.read && !known.has(item.id) && Date.parse(item.createdAt) >= newest);
}
