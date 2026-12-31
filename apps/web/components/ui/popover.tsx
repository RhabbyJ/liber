"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useFloat } from "./float";
import { leaveCopy } from "./leave";
import { onWayOut } from "./way-out";

type TriggerProps = {
  "aria-controls": string;
  "aria-expanded": boolean;
  "aria-haspopup": "dialog" | "menu";
  onClick: () => void;
  ref: RefObject<HTMLButtonElement | null>;
  type: "button";
};

const PanelContext = createContext<{ away: () => void; done: () => void } | null>(null);
/** For a question that a panel leads to: `away()` closes the panel and leaves the question alone on the screen, `done()` ends both. */
export const usePanel = () => useContext(PanelContext);

/**
 * A button that opens a panel next to it. Escape, Back on Android, a press outside, focus moving away, a link in it and another
 * page close it; Escape, a link and `close()` put focus back on the button. A menu also moves with the arrow keys.
 * The panel lies over everything else, so no scrolling list cuts it off. `align` is the side of the button it lines up
 * with; with "none" the panel's own class places it.
 * Spread the trigger props on the button; `className` styles the panel, `rootClassName` the box around both.
 */
export function Popover({ align = "start", children, className, label, role = "dialog", rootClassName, trigger }: {
  align?: "start" | "end" | "none";
  children: (close: () => void) => ReactNode;
  className?: string;
  label: string;
  role?: "dialog" | "menu";
  rootClassName?: string;
  trigger: (props: TriggerProps, open: boolean) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  /** The panel is closed, but a question that was opened from it still stands. */
  const [asking, setAsking] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const id = useId();

  /** A press outside is heard twice: as a press, and as the focus that goes with it. */
  const isShown = useRef(false);
  const dismiss = useCallback((returnFocus: boolean) => {
    if (isShown.current) leaveCopy(panelRef.current!);
    isShown.current = false;
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);
  const close = useCallback(() => dismiss(true), [dismiss]);
  const panel = useMemo(() => ({ away: () => { setAsking(true); close(); }, done: () => setAsking(false) }), [close]);

  /** A question opened from the panel has a dialog of its own: what happens in there does not concern the panel. */
  const elsewhere = useCallback((target: EventTarget | null) =>
    target instanceof Element && target.closest("dialog[open]") !== (rootRef.current?.closest("dialog[open]") ?? null), []);

  useFloat(triggerRef, panelRef, { align, open });

  // Back leads to another page and presses nothing on this one.
  const pathname = usePathname();
  const [openedOn, setOpenedOn] = useState(pathname);
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    isShown.current = true;
    // A menu starts on its first item; a dialog on itself, so nothing in it looks chosen already.
    const first = panelRef.current?.querySelector<HTMLElement>("[data-autofocus]") ?? (role === "menu" ? itemsOf(panelRef.current)[0] : panelRef.current);
    first?.focus({ preventScroll: true });
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target) && !elsewhere(event.target)) dismiss(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    const stop = onWayOut(() => dismiss(true));
    return () => {
      isShown.current = false;
      document.removeEventListener("pointerdown", closeOutside);
      stop?.();
    };
  }, [dismiss, elsewhere, open, role]);

  function onKeyDown(event: KeyboardEvent) {
    if (!open || elsewhere(event.target)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismiss(true);
      return;
    }
    if (role !== "menu" || !["ArrowDown", "ArrowUp", "End", "Home"].includes(event.key)) return;
    const items = itemsOf(panelRef.current);
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0
      : event.key === "End" ? items.length - 1
        : (current + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
    items[next]?.focus();
  }

  return (
    <div
      className={rootClassName}
      onBlur={(event) => {
        if (open && event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget) && !elsewhere(event.relatedTarget)) dismiss(false);
      }}
      onKeyDown={onKeyDown}
      ref={rootRef}
    >
      {trigger({
        "aria-controls": id,
        "aria-expanded": open,
        "aria-haspopup": role,
        onClick: () => (open ? dismiss(true) : setOpen(true)),
        ref: triggerRef,
        type: "button",
      }, open)}
      <div
        aria-label={label}
        className={[align === "none" ? "" : "popover", role === "menu" ? "menu" : "", className].filter(Boolean).join(" ")}
        hidden={!open}
        id={id}
        // Whoever comes back from there finds the page as it was, not the menu.
        onClick={({ target }) => { if (target instanceof Element && target.closest("a") && !elsewhere(target)) dismiss(true); }}
        popover={align === "none" ? undefined : "manual"}
        ref={panelRef}
        role={role}
        tabIndex={-1}
      >
        {open || asking ? <PanelContext value={panel}><Panel close={close} render={children} /></PanelContext> : null}
      </div>
    </div>
  );
}

/** What can be chosen in a menu. Some of it is only there on a phone. */
const itemsOf = (panel: HTMLElement | null) => Array.from(panel?.querySelectorAll<HTMLElement>("[role='menuitem']") ?? []).filter((item) => item.getClientRects().length > 0);

function Panel({ close, render }: { close: () => void; render: (close: () => void) => ReactNode }) {
  return render(close);
}
