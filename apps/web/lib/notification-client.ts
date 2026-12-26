import { pageOf } from "./internal-path";
import { currentLive, publishLive, refreshLive } from "./live";
import { currentPerson, PERSON_HEADER } from "./whose-tab";

// Read receipts for the signed-in person's own notifications. The shell shows them at once; the next
// read of the counts settles any difference. keepalive lets the request finish while the page changes.

export function markNotificationRead(notificationId: string) {
  const live = currentLive();
  if (live.recent.some((item) => item.id === notificationId && !item.read)) {
    publishLive({
      ...live,
      recent: live.recent.map((item) => (item.id === notificationId ? { ...item, read: true } : item)),
      unreadNotifications: Math.max(0, live.unreadNotifications - 1),
    });
  }
  return sendRead({ notificationId });
}

/** Somebody has these pages in front of them ("/messages/1", "/saved?home=2"), so what leads there has nothing left to tell. */
export function markPagesRead(pages: string[]) {
  const { recent, unreadNotifications } = currentLive();
  const unread = recent.filter((item) => !item.read);
  const isKnown = (page: string) => unread.some(({ href }) => pageOf(href) === page);
  // Older ones can lead here as well. The map has another address with every filter, so there it is not worth asking.
  const canBe = (page: string) => unreadNotifications > unread.length && !/^\/(\?|$)/.test(page);
  const hrefs = pages.filter((page) => isKnown(page) || canBe(page));
  if (hrefs.length) void sendRead({ hrefs });
}

/** Shown the moment the server has it, everywhere at once: in the bell, in the count and on the page. */
export async function markAllNotificationsRead() {
  const done = await sendRead({ all: true });
  const live = currentLive();
  if (done) publishLive({ ...live, recent: live.recent.map((item) => ({ ...item, read: true })), unreadNotifications: 0 });
  return done;
}

async function sendRead(body: { all: true } | { hrefs: string[] } | { notificationId: string }) {
  try {
    const response = await fetch("/api/notifications", {
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", [PERSON_HEADER]: currentPerson() },
      keepalive: true,
      method: "PATCH",
      signal: AbortSignal.timeout(10_000),
    });
    // Nobody reads the answer. Left alone it would keep the request open until its time is up.
    void response.body?.cancel();
    refreshLive();
    return response.ok;
  } catch {
    return false;
  }
}
