import { Tabs } from "../ui/tabs";

const PAGES = [
  { href: "/admin", key: "desk", label: "Desk" }, { href: "/admin/people", key: "people", label: "People" },
  { href: "/admin/history", key: "history", label: "History" }, { href: "/admin/health", key: "health", label: "Health" },
] as const;

/** Above every page of the admin area that is not a single case. */
export function AdminTabs({ current }: { current: (typeof PAGES)[number]["key"] }) {
  return <Tabs current={PAGES.find(({ key }) => key === current)!.href} items={PAGES.map(({ href, label }) => ({ href, label }))} label="Admin" />;
}
