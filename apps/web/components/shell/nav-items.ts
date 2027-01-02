import type { AppRole } from "../../server/authz";
import type { IconName } from "../icon";

type NavItem = {
  href: string;
  icon: IconName;
  isActive: (pathname: string) => boolean;
  label: string;
  /** Does not fit a phone's tab bar for this person: it moves to the account menu there. */
  phoneExtra?: boolean;
};

const PHONE_TABS = 5;
const under = (...roots: string[]) => (pathname: string) =>
  roots.some((root) => pathname === root || pathname.startsWith(`${root}/`));

/** The places a signed-in person can go, in the order of the top bar. `adminStep`: an admin who still has to enter their login code. Pages opened from the map keep Map highlighted. */
export function navItems(roles: AppRole[], messagingEnabled: boolean, adminStep = false): NavItem[] {
  const buyer = roles.includes("BUYER");
  const seller = roles.includes("SELLER");
  const admin = roles.includes("ADMIN");
  const items: (NavItem & { phoneOrder: number })[] = [
    { href: "/", icon: "map", isActive: (path) => path === "/" || under("/buyers", "/seller/invite")(path), label: "Map", phoneOrder: 0 },
  ];
  if (seller || admin) items.push({ href: "/saved", icon: "heart", isActive: under("/saved"), label: "Saved", phoneOrder: 5 });
  if (seller) items.push({ href: "/seller/properties", icon: "home", isActive: under("/seller/properties"), label: "Homes", phoneOrder: 1 });
  if (buyer || seller) {
    items.push({
      href: buyer ? "/buyer/invites" : "/seller/invites",
      icon: "mail",
      isActive: under("/buyer/invites", "/seller/invites"),
      label: "Invites",
      phoneOrder: 2,
    });
  }
  if (messagingEnabled && (buyer || seller)) {
    items.push({ href: "/messages", icon: "message", isActive: under("/messages", "/negotiations", "/tours"), label: "Messages", phoneOrder: 3 });
  }
  if (buyer) items.push({ href: "/buyer/profile", icon: "user", isActive: under("/buyer/profile", "/buyer/badges"), label: "Profile", phoneOrder: 4 });
  if (admin || adminStep) items.push({ href: "/admin", icon: "shield", isActive: under("/admin"), label: "Admin", phoneOrder: 6 });

  const onPhone = new Set([...items].sort((a, b) => a.phoneOrder - b.phoneOrder).slice(0, PHONE_TABS).map((item) => item.href));
  return items.map(({ href, icon, isActive, label }) => ({ href, icon, isActive, label, ...(onPhone.has(href) ? {} : { phoneExtra: true }) }));
}
