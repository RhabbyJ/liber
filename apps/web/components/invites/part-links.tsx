"use client";

import Link, { useLinkStatus } from "next/link";
import { useEffect, type ReactNode } from "react";
import { number } from "../../lib/format";
import { listHref, PARTS, type Part } from "../../lib/invite-list";
import styles from "./part-links.module.css";

/**
 * One part of somebody's invites at a time, and how many there are in each. Nothing to choose while all of them are in one.
 * `children` is what else narrows the list down.
 *
 * The part stands in the address, also when the server has chosen it: otherwise the page would go to another one by itself
 * as soon as something changes, or on the way back.
 */
export function PartLinks({ children, counts, current, homeId, path }: {
  children?: ReactNode;
  counts: Record<Part, number>;
  current: Part;
  homeId?: string | null;
  path: string;
}) {
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("show")) history.replaceState(null, "", listHref(path, { homeId, show: current }));
  }, [current, homeId, path]);
  const several = PARTS.filter(({ part }) => counts[part] || part === current).length > 1;
  if (!several && !children) return null;
  return (
    <div className={styles.tools}>
      {several ? (
        <div className={`side-scroll ${styles.strip}`}>
          <nav aria-label="Which invites" className={`segments ${styles.parts}`}>
            {PARTS.map(({ label, part }) => (
              <Link aria-current={part === current ? "page" : undefined} href={listHref(path, { homeId, show: part })} key={part} scroll={false}>
                {label}<Count value={counts[part]} />
              </Link>
            ))}
          </nav>
        </div>
      ) : null}
      {children}
    </div>
  );
}

function Count({ value }: { value: number }) {
  const { pending } = useLinkStatus();
  return <span className={styles.count} data-loading={pending ? "" : undefined}>{number(value)}</span>;
}
