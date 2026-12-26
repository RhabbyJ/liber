import type { Metadata } from "next";
import { NotificationBar, NotificationFeed } from "../../components/notifications/feed";
import { Page } from "../../components/ui/page";
import { readNotificationPage, unreadNotificationCount } from "../../server/notifications";
import { requireUser } from "../../server/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ show?: string | string[] }> }) {
  const user = await requireUser("/notifications");
  const unreadOnly = (await searchParams).show === "unread";
  const [first, unread] = await Promise.all([readNotificationPage(user, { unreadOnly }), unreadNotificationCount(user)]);

  return (
    <Page tabs={<NotificationBar nothing={!first.items.length && !unreadOnly} unread={unread} />} title="Notifications" width="narrow">
      <NotificationFeed first={first} key={String(unreadOnly)} unread={unread} unreadOnly={unreadOnly} />
    </Page>
  );
}
