"use client";

import type { CSSProperties } from "react";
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
    <div className="slider" style={rail(0, at / last)}>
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
    </div>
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
  return (
    <div className="slider" data-range="" style={rail(Math.min(from, to) / last, Math.max(from, to) / last)}>
      <input
        aria-label={labels[0]}
        aria-valuetext={min === null ? "No minimum" : text(min)}
        // At the far right only the left handle can still move, so it has to be on top.
        data-front={from > last / 2 ? "" : undefined}
        max={last}
        min={0}
        onChange={(event) => { const at = Math.min(Number(event.target.value), to); onValue([at === 0 ? null : Math.min(stops[at]!, max ?? Infinity), max]); }}
        step={1}
        type="range"
        value={from}
      />
      <input
        aria-label={labels[1]}
        aria-valuetext={max === null ? "No maximum" : text(max)}
        max={last}
        min={0}
        onChange={(event) => { const at = Math.max(Number(event.target.value), from, 1); onValue([min, Math.max(stops[at]!, min ?? 0)]); }}
        step={1}
        type="range"
        value={to}
      />
    </div>
  );
}

const rail = (from: number, to: number) => ({ "--from": `${from * 100}%`, "--to": `${to * 100}%` }) as CSSProperties;
