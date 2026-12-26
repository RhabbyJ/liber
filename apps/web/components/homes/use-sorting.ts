import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { nearestCell, stepFrom, type Cell } from "../../lib/property-sorting";

/** A finger that rests this long picks a photo up; one that moves on scrolls the page. */
const HOLD_MS = 280;
const SLIP = 6;
/** So close to the edge of the window the page moves along. */
const EDGE = 72;

type Held = { by: "hand" | "keys"; id: string; to: number };

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Sorting a grid by dragging, and with the keys after `pick`. While something is held, nothing moves in the document:
 * the page places each item by `held`, and learns only at the end that it changed. Items carry `data-sort`, controls
 * that are not for dragging `data-fixed`.
 */
export function useSorting({ ids, onSort }: { ids: string[]; onSort: (id: string, to: number) => void }) {
  // By its id, because the list can change in the meantime. One that is no longer in it is no longer held.
  const [taken, setTaken] = useState<Held | null>(null);
  const from = taken ? ids.indexOf(taken.id) : -1;
  if (taken && from < 0) setTaken(null);
  const held = taken && from >= 0 ? { by: taken.by, from, to: Math.min(taken.to, ids.length - 1) } : null;
  const grid = useRef<HTMLUListElement | null>(null);
  /** The copy that follows the pointer. */
  const ghost = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const dragged = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  /** What to call when a drag ends that began many changes ago. */
  const sort = useRef(onSort);
  useEffect(() => { sort.current = onSort; });

  useSmoothMoves(grid);

  // As soon as there is a grid, which can be long after the page: a finger that holds a photo must not scroll it, and only a
  // listener that was there before the touch may say so.
  const setGrid = useCallback((list: HTMLUListElement) => {
    const hold = (event: TouchEvent) => { if (dragging.current && event.cancelable) event.preventDefault(); };
    grid.current = list;
    list.addEventListener("touchmove", hold, { passive: false });
    return () => { grid.current = null; list.removeEventListener("touchmove", hold); stop.current?.(); };
  }, []);

  function onPointerDown(event: ReactPointerEvent, id: string) {
    dragged.current = false;
    if (event.button || !event.isPrimary || held || (event.target as Element).closest("[data-fixed]")) return;
    const touch = event.pointerType === "touch";
    const start = { x: event.clientX, y: event.clientY };
    const index = ids.indexOf(id);
    let at = start;
    let to = index;
    let cells: Cell[] = [];
    let frame = 0;
    const timer = touch ? setTimeout(begin, HOLD_MS) : undefined;

    function begin() {
      cells = Array.from(grid.current?.querySelectorAll<HTMLElement>("[data-sort]") ?? [], (item) => {
        const box = item.getBoundingClientRect();
        return { height: box.height, width: box.width, x: box.x + window.scrollX, y: box.y + window.scrollY };
      });
      dragging.current = true;
      dragged.current = true;
      setTaken({ by: "hand", id, to });
      frame = requestAnimationFrame(follow);
    }
    /** Runs for as long as it is held: the page may move under a pointer that rests. */
    function follow() {
      ghost.current?.style.setProperty("transform", `translate(${at.x}px, ${at.y}px) translate(-50%, -50%) rotate(2deg)`);
      const pull = at.y < EDGE ? at.y - EDGE : Math.max(0, at.y - window.innerHeight + EDGE);
      if (pull) window.scrollBy(0, pull / 5);
      const next = nearestCell(cells, at.x + window.scrollX, at.y + window.scrollY);
      if (next !== to) { to = next; setTaken({ by: "hand", id, to }); }
      frame = requestAnimationFrame(follow);
    }
    function onMove({ clientX, clientY, pointerId }: PointerEvent) {
      if (pointerId !== event.pointerId) return;
      at = { x: clientX, y: clientY };
      if (dragging.current || Math.hypot(at.x - start.x, at.y - start.y) < SLIP) return;
      if (touch) end(); // it scrolls
      else begin();
    }
    function onUp({ pointerId }: PointerEvent) {
      if (pointerId !== event.pointerId) return;
      const moved = dragging.current && to !== index;
      end();
      if (moved) sort.current(id, to);
    }
    const onKey = (key: globalThis.KeyboardEvent) => { if (key.key === "Escape" && dragging.current) { key.preventDefault(); key.stopPropagation(); end(); } };
    const noMenu = (menu: Event) => { if (touch) menu.preventDefault(); };
    function end() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", noMenu);
      dragging.current = false;
      stop.current = null;
      setTaken(null);
      // The click that ends a drag comes at once, and not at all when it ends beside the photos.
      setTimeout(() => { dragged.current = false; }, 100);
    }
    stop.current?.();
    stop.current = end;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", noMenu);
  }

  /** Ends moving with the keys: where it is now, or back where it was. */
  function drop(keep: boolean) {
    if (taken?.by !== "keys" || !held) return;
    setTaken(null);
    if (keep && held.to !== held.from) onSort(taken.id, held.to);
  }
  const step = (key: string) => { if (taken && held) setTaken({ ...taken, to: stepFrom(held.to, key, ids.length) }); };

  function onKeyDown(event: KeyboardEvent) {
    if (held?.by !== "keys") return;
    if (event.key === "Escape") drop(false);
    else if (/^(Arrow|Home|End)/.test(event.key)) step(event.key);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return {
    drop, ghost, grid: setGrid, held, onKeyDown, onPointerDown,
    /** The press that ends a drag is no click on what lies under it. */
    onClickCapture(event: { preventDefault: () => void; stopPropagation: () => void }) {
      if (!dragged.current) return;
      dragged.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    pick: (id: string) => setTaken({ by: "keys", id, to: ids.indexOf(id) }),
    step,
  };
}

/** Whatever stands somewhere else after a change glides there. */
function useSmoothMoves(grid: { current: HTMLElement | null }) {
  const before = useRef({ places: new Map<Element, Cell>(), width: 0 });

  useLayoutEffect(() => {
    const list = grid.current;
    if (!list) return;
    const places = new Map<Element, Cell>();
    for (const item of list.querySelectorAll<HTMLElement>("[data-sort]")) {
      places.set(item, { height: item.offsetHeight, width: item.offsetWidth, x: item.offsetLeft, y: item.offsetTop });
    }
    const { places: old, width } = before.current;
    before.current = { places, width: list.offsetWidth };
    // After a change of the window everything stands somewhere else, and nothing has moved.
    if (width !== list.offsetWidth || calm()) return;
    for (const [item, now] of places) {
      const was = old.get(item);
      if (!was || (was.x === now.x && was.y === now.y && was.width === now.width)) continue;
      item.animate(
        [{ transform: `translate(${was.x - now.x}px, ${was.y - now.y}px) scale(${was.width / now.width}, ${was.height / now.height})`, transformOrigin: "0 0" }, { transform: "none", transformOrigin: "0 0" }],
        { duration: 220, easing: "cubic-bezier(0.2, 0, 0, 1)" },
      );
    }
  });
}
