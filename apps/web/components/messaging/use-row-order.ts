import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { hrefTo } from "./where";

const STILL_MS = 2_500;
const SLIDE_MS = 200;

/**
 * While somebody is about to click in the list, or walks through it with the keyboard, the rows keep their places. What
 * they say changes at once; the order follows when the pointer rests or leaves.
 */
export function useStillUnderPointer<T extends { id: string }>(rows: T[]) {
  const [held, setHeld] = useState<string[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const ids = rows.map(({ id }) => id);
  useEffect(() => () => clearTimeout(timer.current), []);

  function hold() {
    clearTimeout(timer.current);
    timer.current = setTimeout(release, STILL_MS);
    if (!held) setHeld(ids);
  }
  function release() {
    clearTimeout(timer.current);
    // An open menu hangs on its row.
    if (document.querySelector("[data-row-menu][aria-expanded=true]")) timer.current = setTimeout(release, STILL_MS);
    else setHeld(null);
  }
  const place = (id: string) => { const at = held!.indexOf(id); return at < 0 ? held!.length : at; };
  return {
    hold: { onKeyDownCapture: hold, onPointerDownCapture: hold, onPointerLeave: release, onPointerMove: hold },
    rows: held ? [...rows].sort((one, other) => place(one.id) - place(other.id)) : rows,
  };
}

/** A chat that was opened from somewhere else can be further down. Its row comes into view, once. */
export function useOpenRowInView(box: RefObject<HTMLElement | null>, openId?: string) {
  useEffect(() => {
    const list = box.current!;
    const row = list.querySelector<HTMLElement>("li[data-open]");
    if (!row || !list.checkVisibility?.({ visibilityProperty: true })) return;
    const below = row.offsetTop + row.offsetHeight - list.clientHeight;
    if (row.offsetTop < list.scrollTop) list.scrollTo({ top: row.offsetTop });
    else if (below > list.scrollTop) list.scrollTo({ top: below });
  }, [box, openId]);
}

/** Whoever closes a chat goes on at its row. When that has left the list, at the first one in view. */
export function useRowAfterChat(box: RefObject<HTMLElement | null>, openId?: string) {
  useEffect(() => (openId ? () => { requestAnimationFrame(() => goOnAt(openId, box)); } : undefined), [box, openId]);
}

function goOnAt(id: string, box: RefObject<HTMLElement | null>) {
  const list = box.current;
  if (!list || document.activeElement !== document.body) return;
  const rows = Array.from(list.querySelectorAll<HTMLElement>("li > a"));
  const next = rows.find((row) => row.getAttribute("href") === hrefTo(id)) ?? rows.find((row) => row.parentElement!.offsetTop >= list.scrollTop);
  next?.focus({ preventScroll: true });
}

/**
 * Rows that change places slide there, so one sees which chat has moved. Until they stand still a press would hit
 * the wrong one, so it does not count. `order` is what the rows are about, from top to bottom.
 */
export function useSliding(box: RefObject<HTMLElement | null>, order: string) {
  const before = useRef<{ order: string; tops: Map<Element, number> }>({ order, tops: new Map() });
  useLayoutEffect(() => {
    const list = box.current!;
    const rows = Array.from(list.querySelectorAll<HTMLElement>("ul > li"));
    const { order: was, tops } = before.current;
    before.current = { order, tops: new Map(rows.map((row) => [row, row.offsetTop])) };
    // Further down the browser itself keeps the rows in view where they are. On a phone the open chat hides them.
    // Where checkVisibility is missing (Safari before 17.4) nothing slides.
    if (was === order || list.scrollTop > 0 || !list.checkVisibility?.({ visibilityProperty: true }) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const row of rows) {
      const way = (tops.get(row) ?? row.offsetTop) - row.offsetTop;
      if (!way || Math.min(row.offsetTop, row.offsetTop + way) > list.clientHeight) continue;
      row.animate(
        [{ pointerEvents: "none", transform: `translateY(${way}px)` }, { pointerEvents: "none", transform: "none" }],
        { duration: SLIDE_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" },
      );
    }
  });
}
