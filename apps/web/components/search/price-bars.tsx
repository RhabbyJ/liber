"use client";

import type { CSSProperties, PointerEvent } from "react";
import { shortMoney } from "../../lib/format";
import { nearestStop, PRICE_STOPS } from "../../lib/price-stops";
import { Slider } from "../ui/slider";
import styles from "./price-bars.module.css";

const LAST = PRICE_STOPS.length - 1;
const AXIS = [250_000, 500_000, 1_000_000, 2_000_000, 5_000_000];

/**
 * How many buyers there are at every price, as bars that stand on a slider. The mouse shows a price, a press chooses it.
 * What the numbers count, and what is said about them, is up to the page.
 */
export function PriceBars({ buyers, isOld = false, label, onBar, onOver, onSlide, over, price, text }: {
  /** One number for each of PRICE_STOPS. */
  buyers: number[];
  /** They belong to another search, and the next ones are on their way. */
  isOld?: boolean;
  label: string;
  onBar: (price: number) => void;
  onOver: (price: number | null) => void;
  /** Null at the left end. */
  onSlide: (price: number | null) => void;
  /** The price under the mouse. */
  over: number | null;
  price: number | null;
  /** How a price is read aloud. */
  text: (price: number) => string;
}) {
  const most = Math.max(...buyers.slice(1), 1);
  const shown = over ?? price;
  const chosen = shown === null ? null : nearestStop(PRICE_STOPS, shown);
  const priceAt = ({ clientX, currentTarget }: PointerEvent) => {
    const { left, width } = currentTarget.getBoundingClientRect();
    return PRICE_STOPS[Math.min(LAST, Math.max(1, Math.round(((clientX - left) / width) * LAST)))]!;
  };
  return (
    <div>
      <div className={styles.chart}>
        <svg
          aria-hidden="true"
          className={styles.bars}
          data-old={isOld ? "" : undefined}
          // The mouse chooses as it presses, a finger as it lifts: until then it may only be scrolling past.
          onPointerDown={(event) => { if (event.pointerType === "mouse") onBar(priceAt(event)); }}
          onPointerLeave={() => onOver(null)}
          onPointerMove={(event) => { if (event.pointerType === "mouse") onOver(priceAt(event)); }}
          onPointerUp={(event) => { if (event.pointerType !== "mouse") onBar(priceAt(event)); }}
          preserveAspectRatio="none"
          viewBox={`0 0 ${LAST} 100`}
        >
          <rect className={styles.ground} height={100} width={LAST} />
          {buyers.map((count, index) => (index && count ? (
            <rect data-chosen={index === chosen ? "" : undefined} height={(count / most) * 100} key={index} width={0.8} x={index - 0.4} y={100 - (count / most) * 100} />
          ) : null))}
        </svg>
      </div>
      <Slider label={label} onValue={(value) => onSlide(value || null)} stops={PRICE_STOPS} text={text} value={price} />
      <div aria-hidden="true" className={styles.axis}>
        {AXIS.map((value) => <span key={value} style={{ "--at": `${(PRICE_STOPS.indexOf(value) / LAST) * 100}%` } as CSSProperties}>{shortMoney(value)}</span>)}
      </div>
    </div>
  );
}
