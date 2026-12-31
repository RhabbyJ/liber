import { roundBox, type MapBox } from "@liber/validators";
import { whenIdle } from "../../lib/idle";
import { COUNTY_BOX } from "../../lib/map-county";
import { pieceGoal, type Goal } from "../../lib/map-goal";
import { FIRST_ZOOM } from "../../lib/map-pins";
import { boxOf, fit, fitClear, project, scaleAt, toLngLat, toWorld, unproject, zoomAround, type Camera, type LngLat, type Rect, type Size } from "../../lib/map-projection";
import type { Outline } from "../../server/areas/outline";
import { drawn, loadMapbox, STREETS, type StreetMap } from "./mapbox";
import { outlineStreets, quietStreets, viewBoxOf } from "./outline";
import { makeWay, type Mark } from "./street-names";

export type Streets = "failed" | "loading" | "ready";
export type MapView = ReturnType<typeof createMapView>;

type Options = {
  /** The county, drawn by us. It is the map until the streets are there, and stays when they never come. */
  base: SVGSVGElement;
  /** A press on the map beside every pin. */
  onBackground: () => void;
  /** Where somebody has moved the map by hand. False when the address cannot say it any more, because another page is open by now. */
  onMoved: (box: MapBox) => boolean;
  onStreets: (state: Streets) => void;
  root: HTMLElement;
  /** Where the street map goes. */
  streets: HTMLElement;
};

const ZOOM = { max: 17, min: FIRST_ZOOM };
/** Nobody gets lost: the middle of the map stays in or near the county. */
const MIDDLE: MapBox = [-119.4, 32.7, -117.2, 35.2];
/** Told to the street map with every move that is ours, so it comes back with the event. */
const OURS = { ours: true };
const DRAG_PX = 4;
/** From the middle of a pin to its panel, with some air: above or below it, at its side, and above a sheet. */
const BESIDE = { sheet: 52, side: 34, up: 26 };
/** From a panel to the edge of the map. */
const EDGE = 12;
/** With less than this above and below its pin, a panel stands at its side. */
const ENOUGH = 180;
/** On phones, behind the list. */
const HIDDEN: Size = { height: 0, width: 0 };
type Point = [left: number, top: number];
type Tracked = { at: LngLat; panel: boolean };

/**
 * The map without React: one camera, the pins and the panel that follow it, and whichever map lies underneath. Until the
 * street map has loaded it moves, zooms and shows every pin on our own drawing of the county.
 */
export function createMapView({ base, onBackground, onMoved, onStreets, root, streets: place }: Options) {
  /** Holds the pins. It moves into the street map, so dragging and scrolling work on a pin as well. */
  const layer = document.createElement("div");
  root.append(layer);
  const tracked = new Map<HTMLElement, Tracked>();
  const listeners = new Set<() => void>();
  const off = new AbortController();
  let size = HIDDEN;
  /** Its size when it was last seen. */
  let seen = size;
  /** What the address asks for, and what the list is about. */
  let goal: Goal | null = null;
  /** Where the map belongs: where it shows that, or where a hand has put it. Null while nobody can see it, until it is worked out. */
  let aim: Camera | null = null;
  /** Where it stands or is flying to: there, or a little beside it to leave room for a panel. Null when a press has ended the flight. */
  let stand: Camera | null = null;
  /** What is on the screen this moment. */
  let camera: Camera | null = null;
  /** A hand has moved it, and the address does not know yet. */
  let untold = false;
  let map: StreetMap | null = null;
  /** The street map as soon as it can hold what is ours, still behind our drawing. */
  let dressed: StreetMap | null = null;
  let outline: Outline | null = null;
  let marks: Mark[] = [];
  let loading = false;

  const goalCamera = (to: Goal) => (to.numbers ? fitClear(to.box, size, { ...to, numbers: to.numbers, over: buttons(to.box === COUNTY_BOX) }) : fit(to.box, size, to));

  /**
   * Where buttons will lie on the map: its own and, on phones, the one that leads back to the list. "Whole county" is not
   * offered where it leads to.
   */
  function buttons(isCounty: boolean) {
    const { left, top } = root.getBoundingClientRect();
    const own = [...root.querySelectorAll<HTMLElement>("[data-over]")].filter(({ dataset }) => !isCounty || dataset.over !== "county");
    return [...own, ...document.querySelectorAll("[data-floating]")].flatMap((element): Rect[] => {
      const box = element.getBoundingClientRect();
      return box.width ? [{ bottom: box.bottom - top, left: box.left - left, right: box.right - left, top: box.top - top }] : [];
    });
  }

  const clamp = ({ center: [lng, lat], zoom }: Camera): Camera => ({
    center: [Math.min(Math.max(lng, MIDDLE[0]), MIDDLE[2]), Math.min(Math.max(lat, MIDDLE[1]), MIDDLE[3])], zoom: Math.min(Math.max(zoom, ZOOM.min), ZOOM.max),
  });

  function draw() {
    if (!camera || !size.width) return;
    if (!map) {
      base.style.padding = "0"; // the first look, which the server drew, left some room in there
      base.setAttribute("viewBox", viewBoxOf(boxOf(camera, size)));
    }
    for (const [element, one] of tracked) put(element, one);
    for (const listener of listeners) listener();
  }

  function put(element: HTMLElement, { at, panel }: Tracked) {
    // Before the first look nothing has a place yet, and would stand in the corner.
    if (!camera || !size.width) return void (element.style.visibility = "hidden");
    const [left, top] = project(camera, size, at);
    const inView = left > -20 && top > -20 && left < size.width + 20 && top < size.height + 20;
    element.style.visibility = inView ? "" : "hidden";
    const [x, y] = panel ? besidePin(element, [left, top]) : [left, top];
    element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  /** On phones a panel is a sheet over the lower part of the map. The styles place it. */
  const isSheet = (panel: HTMLElement) => panel.offsetWidth >= size.width;

  /** How much room there is above and below a pin, and whether its panel fits at one side of it. */
  const roomAround = (panel: HTMLElement, [left, top]: Point) => ({
    above: Math.floor(top - BESIDE.up - EDGE), below: Math.floor(size.height - top - BESIDE.up - EDGE),
    leftSide: left >= BESIDE.side + panel.offsetWidth + EDGE, rightSide: size.width - left >= BESIDE.side + panel.offsetWidth + EDGE,
  });

  /** Above the pin, below it or at its side, wherever all of it fits. It never gets higher than the largest of these places. */
  function besidePin(panel: HTMLElement, pin: Point): Point {
    if (isSheet(panel)) return [0, 0];
    const [[left, top], width] = [pin, panel.offsetWidth];
    const { above, below, leftSide, rightSide } = roomAround(panel, pin);
    const all = size.height - 2 * EDGE;
    // Never too low to read, even if it then lies on the pin: after a drag by hand the map does not make room.
    panel.style.setProperty("--room", `${Math.max(above, below, leftSide || rightSide ? all : Math.min(ENOUGH, all))}px`);
    const height = panel.offsetHeight;
    const inside = (at: number, length: number, whole: number) => Math.max(EDGE, Math.min(at, whole - length - EDGE));
    if (height <= above || height <= below) return [inside(left - width / 2, width, size.width), height <= above ? top - BESIDE.up - height : top + BESIDE.up];
    return [inside(rightSide ? left + BESIDE.side : left - BESIDE.side - width, width, size.width), inside(top - height / 2, height, size.height)];
  }

  /** Where a pin has to stand so that its panel has room: above a sheet, or on a low map far enough at one side. */
  function roomy(panel: HTMLElement, [left, top]: Point): Point {
    if (isSheet(panel)) return [left, Math.min(top, size.height - panel.offsetHeight - BESIDE.sheet)];
    const { above, below, leftSide, rightSide } = roomAround(panel, [left, top]);
    if (leftSide || rightSide || Math.max(above, below) >= ENOUGH) return [left, top];
    const beside = BESIDE.side + panel.offsetWidth + EDGE + 1; // or rounding would leave it a hair short
    return [left < size.width / 2 ? size.width - beside : beside, top];
  }

  /** The same look, moved a little when the panel of a pin would lie on the pin. */
  function withRoom(look: Camera) {
    for (const [element, { at, panel }] of tracked) {
      if (!panel) continue;
      const [x, y] = project(look, size, at);
      const [left, top] = roomy(element, [x, y]);
      if (left !== x || top !== y) return clamp({ center: unproject(look, size, [size.width / 2 + x - left, size.height / 2 + y - top]), zoom: look.zoom });
    }
    return look;
  }

  /** Our own move: to where the map belongs. */
  function fly(ms: number) {
    map?.stop(); // whatever moves it tells of its end before this begins
    if (!aim || !size.width) return;
    stand = withRoom(aim);
    if (map) return void map.easeTo({ ...stand, duration: ms }, OURS);
    camera = stand;
    draw();
  }

  const makeRoom = () => { if (aim && size.width && !(stand && isClose(withRoom(aim), stand))) fly(300); };

  /** To what the address asks for. If nobody sees the map, that is worked out once somebody does. */
  function toGoal() {
    untold = false;
    aim = goal && size.width ? clamp(goalCamera(goal)) : null;
    fly(700);
  }

  /** It belongs wherever a hand puts it. */
  function byHand(to: Camera) {
    aim = stand = camera = to;
    untold = true;
    draw();
  }

  /**
   * The address hears where a hand has put the map. From further away than an address can lead, the map comes back first. When
   * the address cannot hear it, the map goes back to what that says.
   */
  function tell() {
    if (!untold) return;
    untold = false;
    const near = aim && clamp(aim);
    if (aim && near && !isClose(near, aim)) { aim = near; fly(300); }
    const known = goal;
    const box = piece();
    if (box && onMoved(box)) return;
    goal = known;
    toGoal();
  }

  /** What a hand has set going ends here, and the address hears of it. */
  function halt() {
    if (!untold) return;
    map?.stop(); // a glide tells of its end, a drag does not
    tell();
  }

  /** The piece that is shown becomes the goal: the address will ask for it, and then there is nothing to do. */
  function piece() {
    if (!aim || !size.width) return null;
    const box = roundBox(boxOf(aim, size));
    goal = pieceGoal(box);
    return box;
  }

  const isSame = (one: Size, other: Size) => one.height === other.height && one.width === other.width;

  function resized() {
    const next = root.clientHeight && root.clientWidth ? { height: root.clientHeight, width: root.clientWidth } : HIDDEN;
    if (isSame(next, size)) return;
    halt();
    size = next;
    if (!size.width) return;
    // In another size, on a phone that was turned for example, the same piece of the map stays in view.
    if (!isSame(size, seen)) aim = null;
    seen = size;
    aim ??= goal && clamp(goalCamera(goal));
    map?.resize(OURS); // tells about the old camera once more
    fly(0);
    if (!map) whenIdle(() => void loadStreets());
  }

  async function loadStreets() {
    if (map || loading || !camera || off.signal.aborted) return;
    loading = true;
    onStreets("loading");
    let made: StreetMap | null = null;
    try {
      const library = await loadMapbox();
      if (off.signal.aborted) return;
      made = new library.Map({
        ...camera, container: place, dragRotate: false, locale: { "Map.Title": "Street map" }, maxZoom: ZOOM.max, minZoom: ZOOM.min,
        pitchWithRotate: false, projection: "mercator", style: STREETS, touchPitch: false, trackResize: false,
      });
      const next = made;
      // North stays at the top: our numbers and the piece in the address are worked out for that. `dragRotate` is only about
      // the mouse.
      next.touchZoomRotate.disableRotation();
      next.keyboard.disableRotation();
      await drawn(next, off.signal, () => {
        dressed = next;
        quietStreets(next);
        showOutline(outline);
        makeWay(next, marks);
      });
      if (off.signal.aborted) return made.remove();
      take(made);
    } catch {
      made?.remove();
      map = dressed = null;
      place.replaceChildren();
      if (!off.signal.aborted) onStreets("failed");
    } finally {
      loading = false;
    }
  }

  /** From here on the street map has the camera. */
  function take(made: StreetMap) {
    map = made;
    map.on("move", ({ ours }) => {
      const { lat, lng } = made.getCenter();
      const now: Camera = { center: [lng, lat], zoom: made.getZoom() };
      if (!ours) return byHand(now);
      camera = now;
      draw();
    });
    map.on("moveend", () => {
      if (camera && stand && !isClose(camera, stand)) stand = null;
      tell();
    });
    map.on("click", ({ originalEvent }) => { if (!layer.contains(originalEvent?.target as Node)) onBackground(); });
    map.resize(OURS);
    fly(0);
    const focused = layer.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    map.getCanvasContainer().append(layer);
    focused?.focus({ preventScroll: true });
    onStreets("ready");
  }

  function showOutline(next: Outline | null) {
    outline = next;
    if (!dressed) return;
    const styles = getComputedStyle(root);
    outlineStreets(dressed, outline, { around: styles.getPropertyValue("--ink").trim(), line: styles.getPropertyValue("--green").trim() });
  }

  /** Not the buttons and the panel that lie on it. */
  const isMap = (target: Node) => [base, layer, place].some((part) => part.contains(target));

  handleGestures({
    camera: () => (map ? null : camera), move: (to) => byHand(clamp(to)), moved: tell, onBackground: () => onBackground(), signal: off.signal, size: () => size,
    surface: root, touches: isMap,
  });
  // Whoever goes on to something beside the map means the piece that is shown by then, so the address has it before anything
  // else happens: no list of another place, and no later change of the address in the way of the next page.
  window.addEventListener("click", ({ target }) => {
    const pressed = target as Node;
    if (!isMap(pressed) && !pressed.contains(root)) halt(); // a drag that ends beside the map is a press on what holds both
  }, { capture: true, signal: off.signal });
  // A press on the street map ends our flight. When it was no more than a press, the flight goes on. A tap ends twice: as a
  // touch, and then as the mouse press the browser makes of it.
  for (const type of ["mouseup", "touchend", "touchcancel"]) window.addEventListener(type, () => { if (!stand) fly(300); }, { signal: off.signal });
  // The address leads elsewhere now, and what it has not heard yet does not belong there.
  window.addEventListener("popstate", () => { if (untold) toGoal(); }, { signal: off.signal });
  const observer = new ResizeObserver(resized);
  observer.observe(root);
  /** A panel grows when its buyers arrive. Only a sheet hides more of the map then. */
  const panels = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const [panel, one] = [target as HTMLElement, tracked.get(target as HTMLElement)];
      if (!one) continue;
      put(panel, one);
      if (isSheet(panel) && !untold) makeRoom();
    }
  });

  /** Closer or further away, around a place or the middle. */
  function zoomTo(zoom: number, center?: LngLat) {
    const from = stand ?? aim;
    if (from && size.width) go({ center: center ?? from.center, zoom }, 300);
  }

  /** A press on something of ours moves it like a hand would, and the address knows at once where it leads. */
  function go(to: Camera, ms: number) {
    aim = clamp(to);
    untold = true;
    fly(ms);
    tell();
  }

  return {
    /** Where the map belongs, whatever room a panel needs. */
    box: () => (aim && size.width ? boxOf(aim, size) : null),
    /** What it would show for a goal in its present size. */
    boxFor: (to: Goal) => boxOf(clamp(goalCamera(to)), size),
    destroy() {
      off.abort();
      observer.disconnect();
      panels.disconnect();
      untold = false;
      map?.remove();
      map = dressed = aim = null;
      layer.remove();
    },
    goTo: (to: Goal) => { if (size.width) go(goalCamera(to), 700); },
    layer,
    piece,
    retry: () => void loadStreets(),
    /** Goes there, unless it is there already. */
    show(next: Goal) {
      const same = next.key === goal?.key;
      if (same && next.alone) return; // whoever fitted the home stays in view until there is an answer
      const stays = same && (untold || !goal?.alone);
      goal = next;
      if (stays) return;
      if (!camera && size.width) whenIdle(() => void loadStreets()); // it could not begin without anything to show
      toGoal();
    },
    showOutline,
    /** Something changed about the camera. */
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Keeps this element at a place of the map. A panel stands beside it instead. */
    track(element: HTMLElement, at: LngLat, panel = false) {
      const one = { at, panel };
      tracked.set(element, one);
      put(element, one);
      if (panel) { panels.observe(element); makeRoom(); }
      return () => {
        tracked.delete(element);
        panels.unobserve(element);
        if (panel) setTimeout(makeRoom); // by then the next panel is there, if another pin was pressed
      };
    },
    /** The numbers and names that are shown, for the names the street map writes itself. */
    write(next: Mark[]) {
      marks = next;
      if (dressed) makeWay(dressed, marks);
    },
    zoom: () => camera?.zoom ?? 0,
    /** Quick presses add up. */
    zoomBy: (steps: number) => { if (aim) zoomTo(aim.zoom + steps); },
    zoomTo,
  };
}

/** The street map works out anew where it stands. */
const isClose = (one: Camera, other: Camera) =>
  Math.abs(one.zoom - other.zoom) < 1e-4 && Math.abs(one.center[0] - other.center[0]) < 1e-6 && Math.abs(one.center[1] - other.center[1]) < 1e-6;

/** Dragging, pinching, the wheel and a double press, for as long as there is no street map that does it. */
function handleGestures({ camera, move, moved, onBackground, signal, size, surface, touches }: {
  /** Null while the street map is in charge. */
  camera: () => Camera | null;
  move: (to: Camera) => void;
  moved: () => void;
  onBackground: () => void;
  signal: AbortSignal;
  size: () => Size;
  surface: HTMLElement;
  touches: (target: Node) => boolean;
}) {
  const fingers = new Map<number, Point>();
  let dragged = false;
  let start: Point = [0, 0];
  let settling: ReturnType<typeof setTimeout> | undefined;
  const pointOf = ({ clientX, clientY }: MouseEvent): Point => {
    const { left, top } = surface.getBoundingClientRect();
    return [clientX - left, clientY - top];
  };
  const far = ([x, y]: Point, [otherX, otherY]: Point) => Math.hypot(x - otherX, y - otherY);
  const middle = ([x, y]: Point, [otherX, otherY]: Point): Point => [(x + otherX) / 2, (y + otherY) / 2];
  const pan = (now: Camera, [fromX, fromY]: Point, [toX, toY]: Point): Camera => {
    const [x, y] = toWorld(now.center);
    const scale = scaleAt(now.zoom);
    return { center: toLngLat([x - (toX - fromX) / scale, y - (toY - fromY) / scale]), zoom: now.zoom };
  };
  const settle = () => { clearTimeout(settling); settling = setTimeout(moved, 250); };

  surface.addEventListener("pointerdown", (event) => {
    if (!camera() || event.button || !touches(event.target as Node)) return;
    if (!fingers.size) { dragged = false; start = pointOf(event); }
    fingers.set(event.pointerId, pointOf(event));
  }, { signal });
  window.addEventListener("pointermove", (event) => {
    const [now, before] = [camera(), fingers.get(event.pointerId)];
    if (!now || !before) return;
    const at = pointOf(event);
    if (!dragged && fingers.size === 1 && far(at, start) < DRAG_PX) return;
    dragged = true;
    const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
    fingers.set(event.pointerId, at);
    if (!other) return move(pan(now, before, at));
    const panned = pan(now, middle(before, other), middle(at, other));
    move(zoomAround(panned, size(), panned.zoom + Math.log2(far(at, other) / Math.max(far(before, other), 1)), middle(at, other)));
  }, { signal });
  const lift = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId) || fingers.size) return;
    if (!dragged) { if (event.type === "pointerup" && !(event.target as Element).closest?.("button")) onBackground(); return; }
    // The press that ends a drag is no press on the pin under it.
    const stop = (click: MouseEvent) => { click.preventDefault(); click.stopPropagation(); };
    window.addEventListener("click", stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", stop, { capture: true }));
    moved();
  };
  window.addEventListener("pointerup", lift, { signal });
  window.addEventListener("pointercancel", lift, { signal });
  surface.addEventListener("wheel", (event) => {
    const now = camera();
    if (!now || !touches(event.target as Node)) return;
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
    move(zoomAround(now, size(), Math.min(Math.max(now.zoom - pixels / (event.ctrlKey ? 100 : 400), ZOOM.min), ZOOM.max), pointOf(event)));
    settle();
  }, { passive: false, signal });
  surface.addEventListener("dblclick", (event) => {
    const now = camera();
    if (!now || !touches(event.target as Node)) return;
    move(zoomAround(now, size(), Math.min(now.zoom + 1, ZOOM.max), pointOf(event)));
    settle();
  }, { signal });
}
