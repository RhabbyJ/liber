"use client";

import Link from "next/link";
import { useRef } from "react";
import { useLive } from "../../lib/live";
import { Icon } from "../icon";
import { Popover } from "../ui/popover";
import { MarkAllRead } from "./mark-all-read";
import { NotificationRows } from "./notification-rows";

export function Bell() {
  const { recent, unreadNotifications } = useLive();
  const head = useRef<HTMLDivElement>(null);
  // It stays in the panel, so that Escape still closes it.
  const holdFocus = () => head.current?.closest<HTMLElement>("[role=dialog]")?.focus({ preventScroll: true });

  return (
    <Popover
      align="none"
      className="shell-panel"
      label="Notifications"
      trigger={(props, open) => (
        <button
          {...props}
          aria-label={unreadNotifications ? `Notifications, ${unreadNotifications} unread` : "Notifications"}
          className="icon-button shell-bell"
          title={open ? undefined : "Notifications"}
        >
          <Icon name="bell" size={24} />
          {unreadNotifications ? <span aria-hidden="true" className="count">{unreadNotifications > 99 ? "99+" : unreadNotifications}</span> : null}
        </button>
      )}
    >
      {() => (
        <>
          <div className="shell-panel-head" ref={head}>
            <strong>Notifications</strong>
            {unreadNotifications ? <MarkAllRead onDone={holdFocus} /> : null}
          </div>
          {recent.length ? (
            <ul className="shell-panel-list"><NotificationRows items={recent} /></ul>
          ) : (
            <p className="shell-panel-empty">Nothing yet. Invites, tours and decisions show up here.</p>
          )}
          <Link className="shell-panel-foot" href="/notifications">See all</Link>
        </>
      )}
    </Popover>
  );
}
