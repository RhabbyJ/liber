import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** So close to the end counts as being there. */
const AT_END = 24;
/** So far from it the way back needs a button. */
const FAR = 240;
const PUSH_MS = 220;

/**
 * Keeps the place in a chat. The box is laid out from the bottom up (column-reverse), so the newest message is in view
 * before any script has run, and lines that are added above move nothing. What is left to do by hand: stay where the
 * reader is when something is added below, and notice which lines have really been seen.
 *
 * Every line carries its number in `data-seq`. The reader begins at the line with `data-found`, or at the one with
 * `data-start` when the end is too far from it.
 */
export function useChatScroll({ end, goesOn, last, onSeen }: {
  /** The number of the newest line, which need not be on the screen itself. */
  end: number;
  /** Newer lines are missing, so the last one here is not the end. */
  goesOn: boolean;
  /** Changes whenever something is added at the end. */
  last: string | undefined;
  onSeen: (seq: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  /** Null until it was looked at: a chat can open anywhere, and what is only done at its end must not happen before that. */
  const [place, setPlace] = useState<"end" | "far" | "near" | null>(null);
  /** The first line in view and where it stands, while the reader is somewhere above. */
  const held = useRef<{ line: Element; top: number } | null>(null);
  const height = useRef(0);
  const now = useRef({ end, goesOn, onSeen });
  useLayoutEffect(() => { now.current = { end, goesOn, onSeen }; });

  const look = useCallback(() => {
    const view = box.current;
    if (!view) return;
    const { end: newest, goesOn: isPart, onSeen: tell } = now.current;
    const { bottom, top } = view.getBoundingClientRect();
    const fromEnd = -view.scrollTop;
    const atEnd = !isPart && fromEnd < AT_END;
    const lines = view.querySelectorAll("[data-seq]");
    const first = atEnd ? undefined : lines[endingAbove(lines, top)];
    held.current = first ? { line: first, top: first.getBoundingClientRect().top - top } : null;
    setPlace(atEnd ? "end" : isPart || fromEnd > FAR ? "far" : "near");
    // Seen is what was completely on the screen of somebody who is there, with nothing lying over it.
    if (document.visibilityState !== "visible" || !document.hasFocus() || document.querySelector("dialog[open]")) return;
    const seen = lines[endingAbove(lines, bottom + 1) - 1];
    if (atEnd) tell(newest);
    else if (seen) tell(Number(seen.getAttribute("data-seq")));
  }, []);

  const toEnd = useCallback((smoothly = false) => {
    held.current = null;
    box.current?.scrollTo({ behavior: smoothly && !calm() ? "smooth" : "instant", top: 0 });
  }, []);

  /** Whoever comes back to more than fits begins where they stopped, and a line that was looked for stands in the middle. */
  const toStart = useCallback(() => {
    const view = box.current!;
    const found = view.querySelector("[data-found]");
    const mark = found ?? view.querySelector("[data-start]");
    if (!mark) return;
    const [frame, line] = [view.getBoundingClientRect(), mark.getBoundingClientRect()];
    const above = line.top - frame.top;
    if (found) view.scrollTop += above - Math.max(8, (frame.height - line.height) / 2);
    else if (above < 0) view.scrollTop += above - 8;
    look();
  }, [look]);

  useLayoutEffect(() => {
    toStart();
    height.current = box.current!.scrollHeight;
    look();
  }, [look, toStart]);

  useLayoutEffect(() => {
    const view = box.current!;
    const grown = view.scrollHeight - height.current;
    height.current = view.scrollHeight;
    const before = held.current;
    if (before?.line.isConnected) view.scrollTop += before.line.getBoundingClientRect().top - view.getBoundingClientRect().top - before.top;
    // At the end a new message pushes the others up instead of jumping in. While things move, a press would hit the wrong one.
    else if (grown > 0 && grown < view.clientHeight && !calm()) {
      view.firstElementChild?.animate(
        [{ pointerEvents: "none", transform: `translateY(${grown}px)` }, { pointerEvents: "none", transform: "none" }],
        { duration: PUSH_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" },
      );
    }
    look();
  }, [end, goesOn, last, look]);

  useEffect(() => {
    const view = box.current!;
    let due = 0;
    const soon = () => { due ||= requestAnimationFrame(() => { due = 0; look(); }); };
    // Also when the keyboard opens, the box to write in grows, or lines are added above.
    const resized = new ResizeObserver(() => { height.current = view.scrollHeight; soon(); });
    resized.observe(view);
    // Dialogs and pages that lie over this one are children of the body.
    const uncovered = new MutationObserver(soon);
    uncovered.observe(document.body, { childList: true });
    view.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("focus", soon);
    document.addEventListener("visibilitychange", soon);
    return () => {
      cancelAnimationFrame(due);
      resized.disconnect();
      uncovered.disconnect();
      view.removeEventListener("scroll", soon);
      window.removeEventListener("focus", soon);
      document.removeEventListener("visibilitychange", soon);
    };
  }, [look]);

  return { box, place, toEnd, toStart };
}

/** How many of these lines, from the top down, end above this height. */
function endingAbove(lines: NodeListOf<Element>, line: number) {
  let [from, to] = [0, lines.length];
  while (from < to) {
    const middle = (from + to) >> 1;
    if (lines[middle]!.getBoundingClientRect().bottom > line) to = middle;
    else from = middle + 1;
  }
  return from;
}

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
