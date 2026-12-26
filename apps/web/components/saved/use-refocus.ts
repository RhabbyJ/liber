import { useLayoutEffect, useRef, type FocusEvent } from "react";

/**
 * Where the keyboard goes on in a list that changes at a press; otherwise it would start at the top of the page again.
 * When a row leaves, also after a question in a dialog, the one that takes its place gets the focus. After
 * `showingMore()` the first new one does, or the one it named. Rows carry `data-id`.
 */
export function useRefocus<T extends HTMLElement>(ids: string[]) {
  const ref = useRef<T>(null);
  const last = useRef({ focused: null as string | null, ids, more: false as boolean | string });

  useLayoutEffect(() => {
    const { focused, ids: before, more } = last.current;
    const grown = more !== false && ids.length > before.length;
    const left = focused === null || ids.includes(focused) ? -1 : before.indexOf(focused);
    last.current = { focused: left < 0 ? focused : null, ids, more: grown ? false : more };
    const nowhere = !document.activeElement || document.activeElement === document.body;
    const at = grown ? ids.findIndex((id) => (typeof more === "string" ? id === more : !before.includes(id))) : nowhere ? left : -1;
    if (at < 0) return;
    const rows = ref.current?.querySelectorAll<HTMLElement>("[data-id]") ?? [];
    rows[Math.min(at, rows.length - 1)]?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: grown && more === true });
  }, [ids]);

  return {
    list: {
      // What happens in a dialog that a row has opened reaches the list as well, although it lies elsewhere in the page.
      onBlur: ({ relatedTarget, target }: FocusEvent) => {
        if (!target.isConnected || !ref.current?.contains(target) || ref.current.contains(relatedTarget)) return;
        const question = relatedTarget?.closest("dialog");
        // Only a visit: the answer may take the row away.
        if (!question || question.contains(ref.current)) last.current.focused = null;
      },
      onFocus: ({ target }: FocusEvent) => {
        if (ref.current?.contains(target)) last.current.focused = target.matches(":focus-visible") ? target.closest<HTMLElement>("[data-id]")?.dataset.id ?? null : null;
      },
      ref,
    },
    showingMore: (id?: string) => { last.current.more = id ?? true; },
  };
}
