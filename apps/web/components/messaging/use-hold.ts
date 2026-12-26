import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

const HOLD_MS = 500;
/** A finger never lies quite still. */
const SLACK = 10;

/** A finger that rests on something does what the pointer has a button of its own for. Lifting it afterwards is no press. */
export function useHold(onHold: () => void) {
  const resting = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const held = useRef(false);
  const stop = () => {
    clearTimeout(resting.current?.timer);
    resting.current = null;
  };
  useEffect(() => stop, []);

  return {
    onClick(event: MouseEvent) {
      // A key that is pressed later has nothing to do with the finger.
      if (held.current && event.detail) event.preventDefault();
      held.current = false;
    },
    /** The browser's own menu would come at the same moment. */
    onContextMenu(event: MouseEvent) { if (resting.current || held.current) event.preventDefault(); },
    /** Some browsers send what a mouse does after it, which would take the keyboard away from what has opened. */
    onMouseDown(event: MouseEvent) { if (held.current) event.preventDefault(); },
    onPointerCancel: stop,
    onPointerDown({ clientX, clientY, pointerType }: PointerEvent) {
      stop();
      held.current = false;
      if (pointerType !== "touch") return;
      const timer = setTimeout(() => { stop(); held.current = true; onHold(); }, HOLD_MS);
      resting.current = { timer, x: clientX, y: clientY };
    },
    onPointerMove({ clientX, clientY }: PointerEvent) {
      const from = resting.current;
      if (from && Math.hypot(clientX - from.x, clientY - from.y) > SLACK) stop();
    },
    onPointerUp: stop,
  };
}
