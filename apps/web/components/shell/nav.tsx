"use client";

import Link from "next/link";
import { usePathname, useSelectedLayoutSegments } from "next/navigation";
import { useLastSearch } from "../../lib/last-search";
import { useLive } from "../../lib/live";
import type { AppRole } from "../../server/authz";
import { Icon } from "../icon";
import { navItems } from "./nav-items";

/** The links in the top bar of a desktop and the tabs at the bottom of a phone: the same ones, placed by shell.css. */
export function ShellNav({ adminStep, messagingEnabled, roles }: { adminStep: boolean; messagingEnabled: boolean; roles: AppRole[] }) {
  // The page underneath, not the address: a buyer opened over Saved leaves Saved highlighted.
  const pathname = `/${useSelectedLayoutSegments().filter((part) => !part.startsWith("(")).join("/")}`;
  // The map as it was left. Pressed on the map itself it begins anew.
  const [last, onMap] = [useLastSearch(), usePathname() === "/"];
  const { adminWork, unreadConversations, waitingBuyers, waitingInvites } = useLive();
  const counts: Record<string, { value: number; words: string }> = {
    "/admin": { value: adminWork, words: "waiting" },
    "/buyer/invites": { value: waitingInvites, words: "waiting" },
    "/seller/properties": { value: waitingBuyers, words: "waiting for you" },
    "/messages": { value: unreadConversations, words: "unread" },
  };

  return (
    <nav aria-label="Main" className="shell-nav">
      {navItems(roles, messagingEnabled, adminStep).map((item) => {
        const count = counts[item.href];
        return (
          <Link
            aria-current={item.isActive(pathname) ? "page" : undefined}
            className="shell-tab"
            data-extra={item.phoneExtra ? "" : undefined}
            href={item.href === "/" && !onMap ? last : item.href}
            key={item.href}
          >
            <span aria-hidden="true" className="shell-tab-icon">
              <Icon name={item.icon} size={24} />
              {count?.value ? <span className="count">{count.value > 99 ? "99+" : count.value}</span> : null}
            </span>
            <span className="shell-tab-word" data-word={item.label}>{item.label}</span>
            {count?.value ? <span className="visually-hidden">, {count.value} {count.words}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
