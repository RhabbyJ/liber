"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { number } from "../../lib/format";
import styles from "./show-more.module.css";

/**
 * More of the list that stands before it, or only how much of it there is once nothing more can be shown. How much is
 * shown stands in the address, so a reload and Back keep it. A keyboard goes on at the first new one.
 */
export function ShowMore({ href, label, of }: { href: string | null; label: string; /** How many there are, when somebody knows. */ of?: { all: number; shown: number } }) {
  const router = useRouter();
  const [loading, load] = useTransition();
  const asked = useRef<{ button: Element; count: number; list: Element } | null>(null);
  const goOn = useRef(() => {
    const from = asked.current;
    const at = document.activeElement;
    asked.current = null;
    // Whoever has gone somewhere else meanwhile stays there.
    if (from && (at === from.button || at === document.body)) from.list.children[from.count]?.querySelector<HTMLElement>("a, button")?.focus();
  });
  useEffect(() => { if (!loading) goOn.current(); }, [loading]);
  // With the last ones this button goes away.
  useEffect(() => { const { current } = goOn; return () => current(); }, []);

  function more(button: Element, to: string) {
    const list = button.parentElement!.previousElementSibling;
    if (list) asked.current = { button, count: list.children.length, list };
    load(() => router.replace(to, { scroll: false }));
  }

  return (
    <div className={styles.more}>
      {of ? <span className="meta">Showing {number(of.shown)} of {number(of.all)}</span> : null}
      {href ? (
        <button aria-label={label} className="button secondary" data-busy={loading ? "" : undefined} onClick={({ currentTarget }) => more(currentTarget, href)} type="button">
          Show more
        </button>
      ) : null}
    </div>
  );
}
