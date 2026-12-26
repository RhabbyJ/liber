"use client";

import Link from "next/link";
import { LogOutForm } from "../auth/log-out-form";
import { Icon, type IconName } from "../icon";
import { Avatar } from "../ui/avatar";
import { Popover } from "../ui/popover";

type Item = { href: string; icon: IconName; label: string; phoneOnly?: boolean };

export function AccountMenu({ email, items, person }: {
  email: string;
  items: Item[];
  /** Their own full name on their own colour. */
  person: { color: number; name: string };
}) {
  return (
    <Popover
      align="none"
      className="shell-panel menu"
      label="Account"
      role="menu"
      trigger={(props, open) => (
        <button {...props} aria-label="Account menu" className="shell-avatar" title={open ? undefined : "Account"}>
          <Avatar person={person} size={36} />
        </button>
      )}
    >
      {() => (
        <>
          <div className="account-head" role="presentation">
            <Avatar person={person} />
            <div><strong>{person.name || "Your account"}</strong><span className="meta">{email}</span></div>
          </div>
          <div className="menu-line" role="separator" />
          {items.map((item) => (
            <Link className="menu-item" data-extra={item.phoneOnly ? "" : undefined} href={item.href} key={item.href} role="menuitem">
              <Icon name={item.icon} size={20} />{item.label}
            </Link>
          ))}
          <div className="menu-line" role="separator" />
          <LogOutForm role="presentation">
            <button className="menu-item" role="menuitem" type="submit"><Icon name="logout" size={20} />Log out</button>
          </LogOutForm>
        </>
      )}
    </Popover>
  );
}
