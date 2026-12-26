"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/** A strip that scrolls sideways and never leaves the chosen one out of sight. */
export function KindStrip({ children, className, current }: { children: ReactNode; className?: string; current: string }) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const [box, chosen] = [strip.current!, strip.current!.querySelector("[aria-current]")];
    if (!chosen) return;
    const [all, one] = [box.getBoundingClientRect(), chosen.getBoundingClientRect()];
    box.scrollLeft += one.left + one.width / 2 - all.left - all.width / 2;
  }, [current]);
  return <div className={`side-scroll ${className}`} ref={strip}>{children}</div>;
}
