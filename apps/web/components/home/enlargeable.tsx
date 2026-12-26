"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { held, LARGE, scaled, WHOLE, type Point, type View } from "./enlarge";
import styles from "./enlargeable.module.css";

/** Two presses this close together, in time and place, are one double press. */
const DOUBLE = { ms: 300, px: 30 };
/** A finger never stays quite still. */
const STILL_PX = 8;

/**
 * A picture that gets larger with a double press or two fingers, around the place that was meant, and can be moved then.
 * In its normal size a swipe goes to the strip it stands in. `ratio`: its width by its height. Without it, `children`
 * gets the whole frame and has to fit in by itself.
 */
export function Enlargeable({ children, isCurrent, ratio }: { children: (isLarge: boolean) => ReactNode; isCurrent: boolean; ratio: number | null }) {
  const frame = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const [isLarge, setLarge] = useState(false);

  useEffect(() => {
    const [surface, moving] = [frame.current, picture.current];
    if (!isCurrent || !surface || !moving) return;
    const off = new AbortController();
    const { signal } = off;
    const fingers = new Map<number, Point>();
    let view = WHOLE;
    let start: Point = [0, 0];
    let hasMoved = false;
    let press: { at: Point; time: number } | null = null;

    function put(next: View, isSmooth = false) {
      view = held(next, { height: surface!.clientHeight, width: surface!.clientWidth }, { height: moving!.offsetHeight, width: moving!.offsetWidth });
      moving!.dataset.smooth = String(isSmooth);
      moving!.style.transform = view.scale === 1 ? "" : `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
      setLarge(view.scale > 1);
    }
    const pointOf = ({ clientX, clientY }: PointerEvent): Point => {
      const { height, left, top, width } = surface.getBoundingClientRect();
      return [clientX - left - width / 2, clientY - top - height / 2];
    };
    const far = ([x, y]: Point, [otherX, otherY]: Point) => Math.hypot(x - otherX, y - otherY);

    surface.addEventListener("pointerdown", (event) => {
      if (event.button) return;
      const at = pointOf(event);
      if (!fingers.size) [start, hasMoved] = [at, false];
      fingers.set(event.pointerId, at);
      if (fingers.size > 1) hasMoved = true;
      surface.setPointerCapture(event.pointerId);
    }, { signal });

    surface.addEventListener("pointermove", (event) => {
      const before = fingers.get(event.pointerId);
      if (!before) return;
      const at = pointOf(event);
      fingers.set(event.pointerId, at);
      if (far(at, start) > STILL_PX) hasMoved = true;
      const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
      const moved = ([toX, toY]: Point, [fromX, fromY]: Point): View => ({ ...view, x: view.x + toX - fromX, y: view.y + toY - fromY });
      if (other) {
        const middle = ([x, y]: Point): Point => [(x + other[0]) / 2, (y + other[1]) / 2];
        put(scaled(moved(middle(at), middle(before)), far(at, other) / Math.max(far(before, other), 1), middle(at)));
      } else if (view.scale > 1 && hasMoved) put(moved(at, before));
    }, { signal });

    function lift(event: PointerEvent) {
      if (!fingers.delete(event.pointerId) || fingers.size) return;
      if (hasMoved || event.type === "pointercancel") return void (press = null);
      const now = { at: pointOf(event), time: event.timeStamp };
      const isSecond = press && now.time - press.time < DOUBLE.ms && far(now.at, press.at) < DOUBLE.px;
      press = isSecond ? null : now;
      if (isSecond) put(view.scale > 1 ? WHOLE : scaled(WHOLE, LARGE, now.at), true);
    }
    surface.addEventListener("pointerup", lift, { signal });
    surface.addEventListener("pointercancel", lift, { signal });

    // Otherwise the browser takes two fingers for a swipe, or enlarges the whole page.
    const hold = (event: TouchEvent) => { if (event.cancelable && (event.touches.length > 1 || view.scale > 1)) event.preventDefault(); };
    surface.addEventListener("touchstart", hold, { passive: false, signal });
    surface.addEventListener("touchmove", hold, { passive: false, signal });

    const resized = new ResizeObserver(() => put(view));
    resized.observe(surface);
    return () => {
      off.abort();
      resized.disconnect();
      put(WHOLE);
    };
  }, [isCurrent]);

  return (
    <div className={styles.frame} data-large={isLarge ? "" : undefined} ref={frame}>
      <div className={styles.picture} data-ratio={ratio ? "" : undefined} ref={picture} style={ratio ? { "--ratio": ratio } as CSSProperties : undefined}>
        {children(isLarge)}
      </div>
    </div>
  );
}
