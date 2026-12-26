import Link from "next/link";

/** Tabs between sibling pages. The current one is found by its address. */
export function Tabs({ current, items, label }: {
  current: string;
  items: { count?: number; href: string; label: string }[];
  label: string;
}) {
  return (
    <nav aria-label={label} className="side-scroll tabs">
      {items.map((item) => (
        <Link aria-current={item.href === current ? "page" : undefined} className="tab" href={item.href} key={item.href}>
          {item.label}
          {item.count ? <span className="count">{item.count > 99 ? "99+" : item.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
