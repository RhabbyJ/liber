"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { Icon } from "../icon";
import styles from "./picture-view.module.css";

const STEPS = [1, 1.5, 2, 3, 4, 6];
/** One press on the picture goes this close, and the next one back. */
const CLOSE = 3;
/** Further than this it was a drag, not a press. */
const STILL = 4;

type Point = { x: number; y: number };

/** A photo of a document: a press goes close to that spot, dragging moves it, and it can be turned the right way up. */
export function PictureView({ alt, letter, onFailed, onShown, url }: { alt: string; letter?: string; onFailed: () => void; onShown: () => void; url: string }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<(Point & { left: number; moved: boolean; top: number }) | null>(null);
  /** The spot that stays where it is while the picture grows or turns: where it lies in the window, and in the picture. */
  const hold = useRef<{ at: Point; of: Point } | null>(null);
  const [shape, setShape] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [turns, setTurns] = useState(0);
  const [zoom, setZoom] = useState(1);

  function spotAt(spot?: Point) {
    const [view, picture] = [box.current!.getBoundingClientRect(), box.current!.firstElementChild!.getBoundingClientRect()];
    const at = spot ?? { x: view.left + view.width / 2, y: view.top + view.height / 2 };
    return { at, of: { x: (at.x - picture.left) / picture.width, y: (at.y - picture.top) / picture.height } };
  }
  function zoomTo(next: number, spot?: Point) {
    hold.current = spotAt(spot);
    setZoom(next);
  }
  function turn() {
    const { at, of: { x, y } } = spotAt();
    hold.current = { at, of: { x: 1 - y, y: x } };
    setTurns((count) => count + 1);
  }

  useLayoutEffect(() => {
    const [view, spot] = [box.current, hold.current];
    if (!view || !spot) return;
    hold.current = null;
    const picture = view.firstElementChild!.getBoundingClientRect();
    view.scrollBy({ behavior: "instant", left: picture.left + spot.of.x * picture.width - spot.at.x, top: picture.top + spot.of.y * picture.height - spot.at.y });
  }, [turns, zoom]);

  if (failed) return <p className={styles.failed}>This picture can&apos;t be shown. Open it in a new tab.</p>;

  const place = STEPS.indexOf(zoom);
  const lying = turns % 2 === 1;
  return (
    <div className={styles.frame} data-shown={shape ? "" : undefined} style={{ "--shape": shape ? (lying ? 1 / shape : shape) : 1, "--zoom": zoom } as CSSProperties}>
      <div className={styles.tools}>
        <Step at={place} by={-1} label="Zoom out" letter="-" zoomTo={zoomTo} />
        <output aria-label="Zoom">{Math.round(zoom * 100)}%</output>
        <Step at={place} by={1} label="Zoom in" letter="+" zoomTo={zoomTo} />
        <button aria-keyshortcuts="T" className={styles.turn} onClick={turn} type="button">Turn</button>
      </div>
      <div
        aria-keyshortcuts={letter}
        aria-label={alt}
        className={styles.box}
        data-close={zoom > 1 ? "" : undefined}
        onClick={({ clientX: x, clientY: y }: MouseEvent) => {
          if (drag.current?.moved) return;
          zoomTo(zoom > 1 ? 1 : CLOSE, { x, y });
        }}
        onPointerDown={({ button, clientX: x, clientY: y, currentTarget, pointerId, pointerType }: PointerEvent<HTMLDivElement>) => {
          drag.current = null;
          if (pointerType !== "mouse" || button) return; // fingers scroll by themselves
          drag.current = { left: currentTarget.scrollLeft, moved: false, top: currentTarget.scrollTop, x, y };
          currentTarget.setPointerCapture(pointerId);
        }}
        onPointerMove={({ buttons, clientX, clientY, currentTarget }: PointerEvent<HTMLDivElement>) => {
          const from = drag.current;
          if (!from || !buttons) return;
          const [x, y] = [clientX - from.x, clientY - from.y];
          if (Math.hypot(x, y) > STILL) from.moved = true;
          if (from.moved) currentTarget.scrollTo({ behavior: "instant", left: from.left - x, top: from.top - y });
        }}
        ref={box}
        role="group"
        tabIndex={0}
      >
        <span className={styles.sheet}>
          {/* eslint-disable-next-line @next/next/no-img-element -- it exists only in this window */}
          <img
            alt={alt}
            data-lying={lying ? "" : undefined}
            draggable={false}
            onError={() => { setFailed(true); onFailed(); }}
            onLoad={({ currentTarget: { naturalHeight, naturalWidth } }) => { setShape(naturalWidth / naturalHeight || 1); onShown(); }}
            src={url}
            style={{ rotate: `${turns * 90}deg`, visibility: shape ? undefined : "hidden" }}
          />
        </span>
      </div>
    </div>
  );
}

/** At the end of its way it stays where it is, so whoever presses it with the keyboard does not lose their place. */
function Step({ at, by, label, letter, zoomTo }: { at: number; by: -1 | 1; label: string; letter: string; zoomTo: (zoom: number) => void }) {
  const next = STEPS[at + by];
  return (
    <button aria-disabled={next === undefined || undefined} aria-keyshortcuts={letter} aria-label={label} className="icon-button" onClick={() => { if (next !== undefined) zoomTo(next); }} type="button">
      <Icon name={by < 0 ? "minus" : "plus"} size={20} />
    </button>
  );
}
