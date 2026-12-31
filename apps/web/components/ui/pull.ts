import { useEffect, useRef, type RefObject } from "react";

/** What a finger moves by itself: a map, the handle of a slider. */
const OWN_MOVES = ".slider, .mapboxgl-map";

/**
 * Pulls a sheet down with a finger, away from the bottom of what it stands in. Only while it is a sheet, as wide as that.
 * Whatever is scrolled in it is scrolled back first. When `close` refuses, it goes back to its place; without one it stays.
 */
export function usePull(sheet: RefObject<HTMLElement | null>, close: (() => void) | undefined) {
  const away = useRef(close);
  useEffect(() => { away.current = close; }, [close]);

  useEffect(() => {
    const element = sheet.current!;
    let from: { at: number; x: number; y: number } | null = null;
    let pulled = 0;
    const isSheet = () => element.offsetWidth >= element.parentElement!.clientWidth && !("keyboard" in element.dataset);
    const start = ({ target, timeStamp, touches: [finger, another] }: TouchEvent) => {
      const at = target as Element;
      from = away.current && isSheet() && finger && !another && !at.closest(OWN_MOVES) && !isScrolled(at, element) ? { at: timeStamp, x: finger.clientX, y: finger.clientY } : null;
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
    const back = () => Object.assign(element.style, { transition: "", translate: "" });
    const end = ({ timeStamp, type }: TouchEvent) => {
      const isAway = from && type === "touchend" && isPulledAway({ height: element.offsetHeight, ms: timeStamp - from.at, pulled });
      from = null;
      if (!isAway) return void back();
      away.current?.();
      setTimeout(() => { if (element.isConnected && !("leaving" in element.dataset)) back(); });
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
