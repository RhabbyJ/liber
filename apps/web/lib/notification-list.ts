import { dayKey } from "./format";
import type { NotificationItem } from "./live";

export type FeedPage = { items: NotificationItem[]; /** Where the next page begins. Null after the last one. */ next: string | null };

/** Newest first, as the database orders them. */
const inOrder = (a: NotificationItem, b: NotificationItem) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1);

/** The list with the page that comes after it. */
export function withOlder(shown: NotificationItem[], { items }: FeedPage) {
  const known = new Set(shown.map(({ id }) => id));
  return [...shown, ...items.filter(({ id }) => !known.has(id))];
}

/**
 * The list on the screen after its newest rows were read again. As far down as they reach they decide: a row they do not
 * name is gone, because something newer took its place. In "Unread" it can also have been read somewhere else, so there
 * it stays as read and nothing jumps under the finger. A row never goes back to unread: the answer may be older than the
 * click. `allRead`: nothing is unread any more, which also holds further down.
 */
export function upToDate(shown: NotificationItem[], { items, next }: FeedPage, { allRead = false, unreadOnly = false } = {}) {
  const fresh = new Map(items.map((item) => [item.id, item]));
  const last = items.at(-1);
  const kept = shown.flatMap((item) => {
    const now = fresh.get(item.id);
    const isMissing = !now && (!next || !last || inOrder(item, last) < 0);
    if (isMissing && !unreadOnly) return [];
    return item.read || !(allRead || isMissing || now?.read) ? item : { ...item, read: true };
  });
  const known = new Set(shown.map(({ id }) => id));
  return [...kept, ...items.filter(({ id }) => !known.has(id))].sort(inOrder);
}

/** The list cut into Los Angeles days, in the order it is in. */
export function byDay(items: NotificationItem[]) {
  const days: { day: string; told: NotificationItem[] }[] = [];
  for (const item of items) {
    const day = dayKey(item.createdAt);
    if (days.at(-1)?.day === day) days.at(-1)!.told.push(item);
    else days.push({ day, told: [item] });
  }
  return days;
}
