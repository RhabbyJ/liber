"use client";

import { zonedClock } from "../../lib/format";
import type { NotificationItem } from "../../lib/live";
import { markNotificationRead } from "../../lib/notification-client";
import { notificationIcon } from "../../lib/notification-icon";
import { Icon } from "../icon";
import { PanelLink } from "../ui/panel-link";
import { Ago } from "../ui/time";

/** The rows of the bell and of the notifications page. Opening one marks it read. */
export function NotificationRows({ items, onOpen, timeOnly = false }: {
  items: NotificationItem[];
  onOpen?: (item: NotificationItem) => void;
  /** Under a heading that names the day. */
  timeOnly?: boolean;
}) {
  return items.map((item) => (
    <li key={item.id}>
      <PanelLink
        className="row notice"
        data-unread={item.read ? undefined : ""}
        href={item.href}
        onClick={() => {
          if (!item.read) void markNotificationRead(item.id);
          onOpen?.(item);
        }}
      >
        <Icon className="notice-icon" name={notificationIcon(item.type)} size={24} />
        <span className="row-text">
          <strong>{item.title}</strong>
          {item.body ? <span className="soft">{item.body}</span> : null}
          {timeOnly ? <time className="meta" dateTime={item.createdAt}>{zonedClock(item.createdAt)}</time> : <Ago at={item.createdAt} className="meta" />}
        </span>
        {item.read ? null : <span className="notice-dot"><span className="visually-hidden">Unread</span></span>}
      </PanelLink>
    </li>
  ));
}
