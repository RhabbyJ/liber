"use client";

import { readSearch, writeSearch, type MapBox } from "@liber/validators";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Area } from "../../lib/areas";
import { countOf, number } from "../../lib/format";
import { COUNTY_BOX, isAboutTheCounty } from "../../lib/map-county";
import { whenIdle } from "../../lib/idle";
import { contains, furtherGoal, goalOf, WHOLE_COUNTY } from "../../lib/map-goal";
import { layOut, lookOf, sizeOf, type Name } from "../../lib/map-names";
import { areasUnder, listsBuyers, onlyPlace, pinsAt, pinsFor, pinSteps, pinsUnder, shortCount, wantText, type Pin, type ShownPin } from "../../lib/map-pins";
import type { LngLat } from "../../lib/map-projection";
import type { Outline } from "../../server/areas/outline";
import { Icon } from "../icon";
import { pointAt, usePointed } from "../search/pointed";
import { useSearch } from "../search/search-context";
import { SkipTo } from "../search/skip-to";
import { CountyDrawing } from "./county-drawing";
import styles from "./demand-map.module.css";
import { createMapView, type MapView, type Streets } from "./map-view";
import { loadMapbox } from "./mapbox";
import { drawingOf, loadOutline } from "./outline";
import { PinPanel } from "./pin-panel";
import { textWidth } from "./text-width";

/** Where buyers look: one number for each place somebody wants. */
export function DemandMap({ href, isCurrent, onMoved, pins }: {
  /** The page's own address, for the way back from a buyer. */
  href: string;
  /** Whether the pins count for this search. If not, the next ones are on their way. */
  isCurrent: boolean;
  /** Somebody moved the map by hand. False when the address cannot say it any more. */
  onMoved: (box: MapBox) => boolean;
  pins: Pin[];
}) {
  const { answer, area, change, current, fading, failed, home, query, retry, turn } = useSearch();
  const [root, base, streets] = [useRef<HTMLElement>(null), useRef<SVGSVGElement>(null), useRef<HTMLDivElement>(null)];
  const [view, setView] = useState<MapView | null>(null);
  const [state, setState] = useState<Streets>("loading");
  const [open, setOpen] = useState<string | null>(null);
  const outline = useOutline(area);
  const unknown = current && answer!.gone.includes("area");
  const homeIn = current && isCurrent ? answer!.homeIn : failed ? undefined : null;

  const goal = useMemo(() => goalOf({ area, home, homeIn, pins, query, unknown }), [area, home, homeIn, pins, query, unknown]);
  // The first look, drawn by the server. Afterwards the view moves it.
  const [firstLook] = useState(goal ?? WHOLE_COUNTY);

  const latest = useRef(onMoved);
  useEffect(() => { latest.current = onMoved; }, [onMoved]);
  useEffect(() => {
    const made = createMapView({
      base: base.current!, onBackground: () => setOpen(null), onMoved: (box) => latest.current(box), onStreets: setState, root: root.current!, streets: streets.current!,
    });
    setView(made);
    return () => { made.destroy(); setView(null); setState("loading"); };
  }, [base, root, streets]);
  // On a phone the list comes first, and the map is there at once when somebody asks for it.
  useEffect(() => whenIdle(() => { if (!isThrifty()) loadMapbox().catch(() => {}); }), []);
  // At once, so that nothing is painted in its old place. And after each Back, which can take away what the map had just told.
  useLayoutEffect(() => { if (goal) view?.show(goal); }, [goal, turn, view]);
  useEffect(() => { view?.showOutline(outline); }, [outline, view]);

  const partly = Boolean(answer && answer.all > answer.total);
  return (
    <section aria-busy={!isCurrent} aria-label="Map" className={styles.map} data-map={state} id="map" ref={root} tabIndex={-1}>
      <SkipTo id="buyers">Back to list</SkipTo>
      <CountyDrawing goal={firstLook} ref={base}>
        {outline ? <path className={styles.outline} d={drawingOf(outline)} fillRule="evenodd" /> : null}
      </CountyDrawing>
      <div className={styles.streets} data-ready={state === "ready" ? "" : undefined}><div ref={streets} /></div>
      {view ? <Pins href={href} onOpen={setOpen} open={open} pins={pins} view={view} /> : null}
      <div className={styles.top}>
        {failed ? null : (
          <span aria-hidden="true" className={styles.badge} data-old={current ? undefined : ""} data-over="">
            {current || fading ? `${partly ? `${number(answer!.total)} of ` : ""}${countOf(answer!.all, "buyer")}` : "Looking for buyers"}
          </span>
        )}
        {area ? (
          <button className={styles.tool} data-over="" onClick={() => { const map = view?.piece() ?? null; focusZoom(root.current); change({ area: null, map }); }} type="button">
            Remove outline<Icon name="close" size={16} />
          </button>
        ) : null}
        {view && current && isCurrent ? <Further pins={pins} view={view} /> : null}
        {failed ? <p className={`${styles.trouble} ${styles.said}`} role="status">{failed} <button className="link" onClick={retry} type="button">Try again</button></p> : null}
        {state === "failed" ? <p className={styles.trouble} role="status">The street map could not load. <button className="link" onClick={() => view?.retry()} type="button">Try again</button></p> : null}
      </div>
      {view ? (
        <Controls
          onWhole={area && !query.map ? undefined : () => { focusZoom(root.current); change({ area: null, map: home ? COUNTY_BOX : null }); }}
          view={view}
        />
      ) : null}
    </section>
  );
}

/** Somebody asked the browser to save data. Not every browser tells. */
const isThrifty = () => Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData);

/** "Whole county" and "Remove outline" go away once they are pressed. The keyboard goes on beside them. */
const focusZoom = (map: HTMLElement | null) => map?.querySelector<HTMLElement>("[data-zoom] button")?.focus({ preventScroll: true });

/** Where the numbers are of the buyers in the list, when none of them lies in this part of the map: they want a larger place around it. */
function Further({ pins, view }: { pins: Pin[]; view: MapView }) {
  const { answer } = useSearch();
  const isEmpty = useSyncExternalStore(view.subscribe, () => { const box = view.box(); return box !== null && !pins.some(({ at, from }) => from <= view.zoom() && contains(box, at)); });
  if (!isEmpty || !answer?.total) return null;
  const wanted = (answer.cards ?? answer.previews)!.slice(0, answer.fits).flatMap(({ wishes }) => wishes.areas.slice(0, 1).map(({ slug }) => slug));
  const places = pins.filter(({ areas }) => areas.some((slug) => wanted.includes(slug))).map(({ at }) => at);
  if (!places.length) return null;
  return (
    <button className={styles.tool} data-over="" onClick={(event) => { focusZoom(event.currentTarget.closest("section")); view.goTo(furtherGoal(view.box()!, places)); }} type="button">
      Zoom out to see {countOf(answer.total, "buyer")}
    </button>
  );
}

function useOutline(area: Area | null) {
  const [found, setFound] = useState<{ outline: Outline; slug: string } | null>(null);
  const [slug, shape] = [area?.slug, area?.shape];
  useEffect(() => {
    if (!slug || !shape) return;
    let gone = false;
    // Without its outline a place still has its pins and its buyers.
    loadOutline(slug, shape).then((outline) => { if (!gone) setFound({ outline, slug }); }, () => {});
    return () => { gone = true; };
  }, [shape, slug]);
  return found && found.slug === slug ? found.outline : null;
}

/** How the styles write a name under its number, and the name of a home with its icon and edges. */
const nameWidth = (name: string) => textWidth(name, 0.8125);
const homeWidth = (name: string) => Math.min(textWidth(name, 0.875) + 43, 220);

function Pins({ href, onOpen, open, pins, view }: { href: string; onOpen: (key: string | null) => void; open: string | null; pins: Pin[]; view: MapView }) {
  const { area, change, home, query, viewer } = useSearch();
  const steps = useMemo(() => pinSteps(pins), [pins]);
  // Between two steps the pins only move, and that is none of React's business.
  const step = useSyncExternalStore(view.subscribe, () => steps.filter((zoom) => zoom <= view.zoom()).at(-1) ?? 0);
  const shown = useMemo(() => pinsAt(pins, step), [pins, step]);
  // Further in there is room for more names.
  const near = useSyncExternalStore(view.subscribe, () => lookOf(view.zoom()));
  const { isBelow, names } = useMemo(
    () => layOut({ home: home?.at ? { at: home.at, width: homeWidth(home.name) } : null, pins, shown, widthOf: nameWidth, zoom: Math.max(near, step) }), [home, near, pins, shown, step],
  );
  useEffect(() => { view.write(shown.map(({ at, count, index }) => ({ at, size: sizeOf(count), ...names.get(index)! }))); }, [names, shown, view]);

  const pointed = usePointed("card");
  const active = useMemo(() => pointed && pinsFor(pins, pointed, step), [pins, pointed, step]);
  const opened = shown.find((pin) => listsBuyers(pin) && pin.areas.join() === open);
  // A pin that is gone does not open again by itself once it is back.
  useEffect(() => { if (open !== null && !opened) onOpen(null); }, [onOpen, open, opened]);
  const under = opened ? pinsUnder(pins, opened.index, step) : [];
  const only = onlyPlace(under);
  // Everywhere: a pin counts all who want its place, whatever is chosen in the list.
  const asks = writeSearch({ ...query, area: null, map: null, page: 1 });
  const anywhere = useMemo(() => readSearch(asks).query, [asks]);
  const [buttons] = useState(() => new Map<string, HTMLButtonElement>());
  const live = useRef({ onOpen, open, pins, step });
  useEffect(() => { live.current = { onOpen, open, pins, step }; });

  const [press] = useState(() => (pin: ShownPin) => {
    const now = live.current;
    const key = pin.areas.join();
    if (listsBuyers(pin)) return now.onOpen(now.open === key ? null : key);
    now.onOpen(null);
    goCloser(view, pin);
  });
  const backToPin = () => buttons.get(open!)?.focus({ preventScroll: true });
  const [point] = useState(() => (pin: ShownPin | null) => pointAt(pin && { by: "pin", places: areasUnder(live.current.pins, pin.index, live.current.step) }));

  return (
    <>
      {createPortal(
        <>
          {home?.at ? <HomeMark at={home.at} isBelow={isBelow} name={home.name} view={view} /> : null}
          <ul className={styles.pins}>
            {shown.map((pin) => (
              <PinButton
                active={active?.has(pin.index) ?? false} key={pin.areas.join()} keep={buttons} name={names.get(pin.index)!.lines.join("\n")} onPoint={point} onPress={press}
                open={pin === opened} pin={pin} side={names.get(pin.index)!.side} view={view}
              />
            ))}
          </ul>
        </>,
        view.layer,
      )}
      {opened ? (
        <PinPanel
          href={href}
          key={open}
          onClose={(returnFocus) => { if (returnFocus) backToPin(); onOpen(null); }}
          onCloser={opened.opensAt === null ? undefined : () => { backToPin(); onOpen(null); goCloser(view, opened); }}
          names={under.flatMap(({ names: own }) => own)}
          pin={opened}
          places={under.flatMap(({ areas }) => areas)}
          query={anywhere}
          search={only && only.slug !== area?.slug ? { name: only.name, start: () => { backToPin(); onOpen(null); change({ area: only.slug, map: null }); } } : undefined}
          view={view}
          viewer={viewer}
        />
      ) : null}
    </>
  );
}

/** To where a pin comes apart. */
const goCloser = (view: MapView, { at, opensAt }: ShownPin) => view.zoomTo(Math.max(view.zoom() + 1.5, opensAt! + 0.05), at);

const PinButton = memo(function PinButton({ active, keep, name, onPoint, onPress, open, pin, side, view }: {
  active: boolean;
  keep: Map<string, HTMLButtonElement>;
  name: string;
  onPoint: (pin: ShownPin | null) => void;
  onPress: (pin: ShownPin) => void;
  open: boolean;
  pin: ShownPin;
  /** Where its name stands. Without room for it one sees it by pointing at the number. */
  side: Name["side"];
  view: MapView;
}) {
  const item = useRef<HTMLLIElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [lng, lat] = pin.at;
  const key = pin.areas.join();
  useLayoutEffect(() => view.track(item.current!, [lng, lat]), [lat, lng, view]);
  useLayoutEffect(() => { keep.set(key, button.current!); return () => { keep.delete(key); }; }, [keep, key]);
  const off = () => onPoint(null);
  const on = () => onPoint(pin);
  return (
    <li data-active={active || open ? "" : undefined} ref={item}>
      <button
        aria-expanded={listsBuyers(pin) ? open : undefined}
        aria-label={wantText(pin)}
        className={styles.pin}
        data-size={sizeOf(pin.count)}
        onBlur={off}
        onClick={() => onPress(pin)}
        onFocus={on}
        onPointerEnter={on}
        onPointerLeave={off}
        ref={button}
        type="button"
      >
        {shortCount(pin.count)}
        {side || !open ? <span aria-hidden="true" className={side ? styles.name : styles.hint} data-side={side ?? undefined}>{name}</span> : null}
      </button>
    </li>
  );
});

function HomeMark({ at: [lng, lat], isBelow, name, view }: { at: LngLat; isBelow: boolean; name: string; view: MapView }) {
  const mark = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => view.track(mark.current!, [lng, lat]), [lat, lng, view]);
  return <div className={styles.home} data-below={isBelow ? "" : undefined} ref={mark}><span><Icon name="home" size={16} /><b>{name}</b></span></div>;
}

/** `onWhole`: left out while a place is chosen, because its cross in the search box does the same. */
function Controls({ onWhole, view }: { onWhole?: () => void; view: MapView }) {
  const whole = useSyncExternalStore(view.subscribe, () => { const box = view.box(); return !box || isAboutTheCounty(box, view.boxFor(WHOLE_COUNTY)); });
  return (
    <div className={styles.corner}>
      {/* It keeps its place where it is not offered, so that no number goes there before it comes. */}
      {onWhole ? <button className={styles.tool} data-gone={whole ? "" : undefined} data-over="county" onClick={onWhole} type="button">Whole county</button> : null}
      <div className={styles.zoom} data-over="" data-zoom="">
        <button aria-label="Zoom in" onClick={() => view.zoomBy(1)} type="button"><Icon name="plus" size={20} /></button>
        <button aria-label="Zoom out" onClick={() => view.zoomBy(-1)} type="button"><Icon name="minus" size={20} /></button>
      </div>
    </div>
  );
}
