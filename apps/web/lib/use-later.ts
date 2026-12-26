import { useLayoutEffect, useState } from "react";

/**
 * For somebody who is still dragging or typing: `later(value, ms)` runs once they have paused, with the last value.
 * Going away runs it at once, so nothing that was typed is lost. `shown`: the value that counts now. When another one
 * comes from outside, by "Clear" for example, or when Back leads to another `turn` of the page, whatever still waits is out
 * of date and never runs.
 */
export function useLater<T>(run: (value: T) => void, shown?: T, turn?: number) {
  const [{ flush, follow, later }] = useState(() => createLater(run, shown, turn));
  useLayoutEffect(() => follow(run, shown, turn));
  // Before the effects of whatever closes around it are cleaned up.
  useLayoutEffect(() => flush, [flush]);
  return later;
}

/** The same without React. */
export function createLater<T>(run: (value: T) => void, shown?: T, turn?: number) {
  let waiting: { timer: ReturnType<typeof setTimeout>; value: T } | null = null;
  /** What the last picture of the page showed, and what was said since. */
  let [seen, said, at] = [shown, shown, turn];
  const drop = () => {
    clearTimeout(waiting?.timer);
    waiting = null;
  };
  const flush = () => {
    if (!waiting) return;
    const { value } = waiting;
    said = value;
    drop();
    run(value);
  };
  return {
    flush,
    /** What the page says with each of its pictures. */
    follow(next: (value: T) => void, now?: T, step?: number) {
      run = next;
      if (now === seen && step === at) return;
      if (now !== said || step !== at) drop();
      [seen, said, at] = [now, now, step];
    },
    later(value: T, ms: number) {
      drop();
      waiting = { timer: setTimeout(flush, ms), value };
    },
  };
}
