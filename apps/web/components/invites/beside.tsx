"use client";

import { type ReactNode, useEffect, useRef } from "react";

/** Stays in sight beside the home. Taller than the window, it moves along until its end is in sight: that is where the buttons are. */
export function Beside({ children, className }: { children: ReactNode; className: string }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => box.current?.style.setProperty("--height", `${entry.borderBoxSize[0].blockSize}px`));
    watcher.observe(box.current!);
    return () => watcher.disconnect();
  }, []);
  return <aside className={className} ref={box}>{children}</aside>;
}
