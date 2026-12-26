import { useEffect, useRef, type RefObject } from "react";

declare global {
  interface Window {
    /** Newer than the browser types of this project. It hears Escape and, on Android, the Back key. */
    CloseWatcher?: new () => EventTarget & { destroy(): void };
  }
}

type Close = (returnFocus: boolean) => void;

/**
 * How something that lies on the map is closed, besides its own button: with Escape, with the Back key of a phone where
 * the browser tells of it, and, while it is a sheet at the bottom of the map, by pulling it down.
 */
export function useSheet(sheet: RefObject<HTMLElement | null>, onClose: Close) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);

  useEffect(() => {
    // From anywhere on the map: whoever has dragged it no longer has the focus in here.
    const isHere = () => document.activeElement === document.body || Boolean(document.activeElement?.closest("[data-map]"));
    if (window.CloseWatcher) {
      const watcher = new window.CloseWatcher();
      watcher.addEventListener("close", () => close.current(isHere()));
      return () => watcher.destroy();
    }
    const onKey = ({ key }: KeyboardEvent) => { if (key === "Escape" && !document.querySelector(":modal") && isHere()) close.current(true); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const element = sheet.current!;
    let from: { at: number; x: number; y: number } | null = null;
    let pulled = 0;
    const start = ({ target, timeStamp, touches: [finger, another] }: TouchEvent) => {
      const isSheet = element.offsetWidth >= element.parentElement!.clientWidth;
      from = isSheet && finger && !another && !isScrolled(target as Element, element) ? { at: timeStamp, x: finger.clientX, y: finger.clientY } : null;
      pulled = 0;
    };
    const move = (event: TouchEvent) => {
      if (!from) return;
      const [aside, down] = [event.touches[0]!.clientX - from.x, event.touches[0]!.clientY - from.y];
      // Up or to a side: that scrolls what is in it.
      if (!pulled && (down < 0 || Math.abs(aside) > down)) return void (from = null);
      if (!down && !pulled) return;
      if (event.cancelable) event.preventDefault();
      pulled = Math.max(down, 0);
      Object.assign(element.style, { transition: "none", translate: `0 ${pulled}px` });
    };
    const end = ({ timeStamp, type }: TouchEvent) => {
      const away = from && type === "touchend" && isPulledAway({ height: element.offsetHeight, ms: timeStamp - from.at, pulled });
      from = null;
      if (away) return close.current(true);
      Object.assign(element.style, { transition: "", translate: "" });
    };
    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end);
    element.addEventListener("touchcancel", end);
    return () => {
      element.removeEventListener("touchstart", start);
      element.removeEventListener("touchmove", move);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", end);
    };
  }, [sheet]);
}

/** A quarter of its height, or a quick flick. */
export const isPulledAway = ({ height, ms, pulled }: { height: number; ms: number; pulled: number }) => pulled > height / 4 || (pulled > 20 && pulled / Math.max(ms, 1) > 0.5);

function isScrolled(at: Element | null, until: Element) {
  for (let element = at; element && until.contains(element); element = element.parentElement) if (element.scrollTop > 0) return true;
  return false;
}
