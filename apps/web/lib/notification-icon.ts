import type { IconName } from "../components/icon";

const ICONS: [prefix: string, icon: IconName][] = [
  ["INVITE", "mail"], ["STILL", "mail"], ["DEAL", "message"], ["MESSAGE", "message"], ["TOUR", "calendar"], ["LOI", "doc"], ["SEARCH", "search"], ["SAVED", "heart"],
  ["PRICE", "tag"], ["DOCUMENT", "check-shield"], ["BADGE", "check-shield"], ["HOME", "home"], ["SELLER", "key"], ["PROFILE", "user"], ["ACCOUNT", "user"], ["NAME", "user"],
  ["ADMIN", "shield"], ["REPORT", "shield"],
];

/** The icon of a notification, from the first word of its type. */
export function notificationIcon(type: string): IconName {
  return ICONS.find(([prefix]) => type.toUpperCase().startsWith(prefix))?.[1] ?? "bell";
}
