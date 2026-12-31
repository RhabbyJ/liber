import { useCallback, useEffect, useRef, type RefObject } from "react";
import { usePull } from "../ui/pull";
import { onWayOut } from "../ui/way-out";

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
    const stop = onWayOut(() => close.current(isHere()));
    if (stop) return stop;
    const onKey = ({ key }: KeyboardEvent) => { if (key === "Escape" && !document.querySelector(":modal") && isHere()) close.current(true); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  usePull(sheet, useCallback(() => close.current(true), []));
}
