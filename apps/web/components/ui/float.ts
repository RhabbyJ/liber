import { useLayoutEffect, type RefObject } from "react";

const GAP = 8;
type Options = {
  /** The side of the anchor to line up with. "none" leaves the panel where its own styles put it. */
  align?: "start" | "end" | "none";
  gap?: number;
  open: boolean;
  /** As wide as the anchor. */
  stretch?: boolean;
};

/** Safari before 17 and Firefox before 125 have no popovers. There `data-shown` marks the open one, and ui.css puts it on top. */
const hasPopovers = () => typeof HTMLElement.prototype.showPopover === "function";
const isShown = (panel: HTMLElement) => (hasPopovers() ? panel.matches(":popover-open") : "shown" in panel.dataset);

/** Whether a menu or a list lies over the page right now. */
export function somethingFloats() {
  return Array.from(document.querySelectorAll<HTMLElement>("[popover]")).some(isShown);
}

/**
 * Puts a panel at a place in the window. Without popovers it stays where it is in the page, and in the browsers of that time
 * a part that is a container (container-type) holds everything fixed inside of it: where it came to stand says by how much.
 */
export function putAt(panel: HTMLElement, left: number, top: number) {
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
  if (hasPopovers()) return;
  const is = panel.getBoundingClientRect();
  panel.style.left = `${2 * left - is.left}px`;
  panel.style.top = `${2 * top - is.top}px`;
}

/**
 * Shows an element with popover="manual" next to its anchor and over everything else, so no scrolling list or dialog
 * cuts it off: below the anchor, above it when there is more room there, and never past the edge of the window.
 */
export function useFloat(anchorRef: RefObject<HTMLElement | null>, panelRef: RefObject<HTMLElement | null>, { align = "start", gap = GAP, open, stretch = false }: Options) {
  useLayoutEffect(() => {
    const [anchor, panel] = [anchorRef.current, panelRef.current];
    if (!open || align === "none" || !anchor || !panel) return;
    if (!hasPopovers()) panel.dataset.shown = "";
    else if (!isShown(panel)) panel.showPopover();

    const place = () => {
      const at = anchor.getBoundingClientRect();
      const { clientHeight, clientWidth } = document.documentElement;
      if (stretch) panel.style.width = `${at.width}px`;
      const below = clientHeight - at.bottom - gap - GAP;
      const above = at.top - gap - GAP;
      const over = panel.scrollHeight > below && above > below;
      panel.style.maxHeight = `${Math.max(over ? above : below, 120)}px`;
      const left = align === "end" ? at.right - panel.offsetWidth : at.left;
      putAt(panel, Math.max(GAP, Math.min(left, clientWidth - panel.offsetWidth - GAP)), over ? at.top - gap - panel.offsetHeight : at.bottom + gap);
    };
    place();
    // Its content may still grow, and the page under it may scroll.
    const resized = new ResizeObserver(place);
    resized.observe(panel);
    resized.observe(anchor);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { capture: true, passive: true });
    return () => {
      resized.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, { capture: true });
      if (!hasPopovers()) delete panel.dataset.shown;
      else if (isShown(panel)) panel.hidePopover();
    };
  }, [align, anchorRef, gap, open, panelRef, stretch]);
}
