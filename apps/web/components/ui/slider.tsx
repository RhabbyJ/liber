"use client";

import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { nearestStop } from "../../lib/price-stops";

type Shared = {
  /** The amounts it can stand on, each the same distance from the next. */
  stops: readonly number[];
  /** How an amount is read aloud: `money`, for example. */
  text: (amount: number) => string;
};

/** One handle on a rail. Put the exact amount in a NumberInput next to it: a slider alone is hard to set precisely. */
export function Slider({ label, onValue, stops, text, value }: Shared & { label: string; onValue: (amount: number) => void; value: number | null }) {
  const last = stops.length - 1;
  const at = value === null ? 0 : nearestStop(stops, value);
  return (
    <Rail green={[0, at]} last={last} move={(_, to) => onValue(stops[to]!)} places={[at]}>
      <input
        aria-label={label}
        aria-valuetext={value === null ? "Not set" : text(value)}
        max={last}
        min={0}
        onChange={(event) => onValue(stops[Number(event.target.value)]!)}
        step={1}
        type="range"
        value={at}
      />
    </Rail>
  );
}

/**
 * Two handles on a rail. The left end means "no minimum" (null). The handles stop at each other, also where the other
 * amount was typed and lies between two stops.
 */
export function RangeSlider({ labels, onValue, stops, text, value: [min, max] }: Shared & {
  labels: [min: string, max: string];
  onValue: (value: [min: number | null, max: number | null]) => void;
  value: [min: number | null, max: number | null];
}) {
  const last = stops.length - 1;
  const from = min === null ? 0 : nearestStop(stops, min);
  const to = max === null ? last : nearestStop(stops, max);
  const setMin = (wanted: number) => { const at = Math.min(wanted, to); onValue([at === 0 ? null : Math.min(stops[at]!, max ?? Infinity), max]); };
  const setMax = (wanted: number) => { const at = Math.max(wanted, from, 1); onValue([min, Math.max(stops[at]!, min ?? 0)]); };
  return (
    <Rail green={[Math.min(from, to), Math.max(from, to)]} last={last} move={(handle, wanted) => (handle ? setMax : setMin)(wanted)} places={[from, to]}>
      <input
        aria-label={labels[0]}
        aria-valuetext={min === null ? "No minimum" : text(min)}
        max={last}
        min={0}
        onChange={(event) => setMin(Number(event.target.value))}
        step={1}
        type="range"
        value={from}
      />
      <input
        aria-label={labels[1]}
        aria-valuetext={max === null ? "No maximum" : text(max)}
        max={last}
        min={0}
        onChange={(event) => setMax(Number(event.target.value))}
        step={1}
        type="range"
        value={to}
      />
    </Rail>
  );
}

/** How far from the middle of a handle a finger still holds it, in pixels. */
const REACH = 22;

/**
 * The line, and what the mouse and fingers do on it. The handles take the keyboard, but no presses: two that are close to each
 * other would cover each other. A press beside them brings one there. A finger that scrolls past changes nothing.
 */
function Rail({ children, green: [from, to], last, move, places }: {
  children: ReactNode;
  green: [from: number, to: number];
  last: number;
  move: (handle: number, to: number) => void;
  places: number[];
}) {
  /** `grip` is how far from its middle the handle is held, so that it does not jump under the finger. */
  const held = useRef<{ grip: number | null; handle: number | null; moved: boolean; x: number } | null>(null);
  const look = ({ clientX, currentTarget }: PointerEvent) => {
    const { left, width } = currentTarget.getBoundingClientRect();
    return { at: ((clientX - left) / width) * last, reach: (REACH / width) * last };
  };
  const focus = ({ currentTarget }: PointerEvent, handle: number) => currentTarget.querySelectorAll("input")[handle]!.focus({ preventScroll: true });
  const bring = (handle: number, at: number) => {
    const stop = Math.min(last, Math.max(0, Math.round(at)));
    if (stop !== places[handle]) move(handle, stop);
  };
  return (
    <div
      className="slider"
      onMouseDown={(event) => event.preventDefault()} // the handle keeps the focus
      onPointerCancel={() => { held.current = null; }}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button) return;
        const { at, reach } = look(event);
        const handle = handleAt(places, at, reach);
        const grip = at - places[handle ?? 0]!;
        const isOn = Math.abs(grip) <= reach;
        held.current = { grip: isOn ? grip : null, handle, moved: false, x: event.clientX };
        event.currentTarget.setPointerCapture(event.pointerId);
        focus(event, handle ?? 0);
        if (!isOn && event.pointerType === "mouse") bring(handle!, at);
      }}
      onPointerMove={(event) => {
        const hold = held.current;
        if (!hold || (!hold.moved && Math.abs(event.clientX - hold.x) < 3)) return;
        hold.moved = true;
        if (hold.handle === null) focus(event, hold.handle = event.clientX < hold.x ? 0 : 1);
        bring(hold.handle, look(event).at - (hold.grip ?? 0));
      }}
      onPointerUp={(event) => {
        const hold = held.current;
        held.current = null;
        if (hold?.grip === null && !hold.moved) bring(hold.handle!, look(event).at);
      }}
      style={{ "--from": `${(from / last) * 100}%`, "--to": `${(to / last) * 100}%` } as CSSProperties}
    >
      {children}
    </div>
  );
}

/** The handle a press takes. Null while two stand in one place and are pressed there: then the way the finger goes decides. */
export function handleAt(places: number[], at: number, reach: number) {
  const [first, second] = places as [number, number?];
  if (second === undefined) return 0;
  if (first === second) return Math.abs(at - first) <= reach ? null : at < first ? 0 : 1;
  return Math.abs(at - first) < Math.abs(at - second) ? 0 : 1;
}
