import { readSearch, writeSearch } from "@liber/validators";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Next to the map the list scrolls by itself, on narrow windows the page does. */
const BESIDE_THE_MAP = "(min-width: 1008px)";

/** How far down the list was when this step of the history was left. The browser keeps it with the step, also over a reload. */
const noted = () => (window.history.state as { list?: number } | null)?.list;

/**
 * The place in the list. Whoever goes back finds the card they came from, also from another page; whoever asks for
 * something new starts at the top. `text` is the search whose answer is shown. A guest who has an account now starts at the
 * top, too: the list is another one, and what comes next stands over it.
 */
export function useListScroll(box: RefObject<HTMLElement | null>, text: string, guest: boolean) {
  const shown = useRef<string | null>(null);
  const wasGuest = useRef(guest);
  useLayoutEffect(() => {
    if (wasGuest.current && !guest) scroller(box).scrollTop = 0;
    wasGuest.current = guest;
  }, [box, guest]);

  useLayoutEffect(() => {
    if (shown.current === text) return;
    const isFirst = shown.current === null;
    shown.current = text;
    const at = noted();
    if (at !== undefined || !isFirst) scroller(box).scrollTop = at ?? 0;
  }, [box, text]);

  /** Not while a buyer lies over this page, and not under another search, whose answer is still on its way. */
  const [note] = useState(() => () => {
    if (window.location.pathname !== "/" || writeSearch(readSearch(window.location.search).query) !== shown.current) return;
    const list = Math.round(scroller(box).scrollTop);
    if (list === noted()) return;
    try {
      window.history.replaceState({ ...window.history.state, list }, "");
    } catch {
      // Safari refuses more than a hundred changes in half a minute.
    }
  });
  // Next.js writes the step anew whenever the server has made the page again.
  useEffect(() => note());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => { clearTimeout(timer); timer = setTimeout(note, 150); };
    const over = new AbortController();
    for (const target of [box.current, window]) target?.addEventListener("scroll", later, { passive: true, signal: over.signal });
    // Whoever scrolls and presses at once is on the next page before the time is up.
    window.addEventListener("click", note, { capture: true, signal: over.signal });
    window.addEventListener("pagehide", note, { signal: over.signal });
    return () => { clearTimeout(timer); over.abort(); };
  }, [box, note]);
}

const scroller = (box: RefObject<HTMLElement | null>) => (window.matchMedia(BESIDE_THE_MAP).matches && box.current) || document.documentElement;
