// For the tests of the map: as much of a page as it needs, and a street map with the rules of the real one.
import { vi } from "vitest";
import type { Camera, LngLat, Size } from "../../lib/map-projection";

/** An element of the page: what it lies in, where and how large. */
export class Thing extends EventTarget {
  dataset: { over?: string } = {};
  parent: Thing | null = null;
  parts: Thing[] = [];
  style = { setProperty: () => {} };
  viewBox = "";
  constructor(public width = 0, public height = 0, public left = 0, public top = 0) { super(); }
  get clientHeight() { return this.height; }
  get clientWidth() { return this.width; }
  get offsetHeight() { return this.height; }
  get offsetWidth() { return this.width; }
  append(...things: Thing[]) {
    for (const thing of things) { thing.remove(); thing.parent = this; this.parts.push(thing); }
  }
  contains(thing: Thing | null): boolean { return !!thing && (thing === this || this.contains(thing.parent)); }
  getBoundingClientRect() { return { bottom: this.top + this.height, left: this.left, right: this.left + this.width, top: this.top, width: this.width }; }
  querySelectorAll() { return this.parts.filter(({ dataset }) => dataset.over !== undefined); }
  remove() {
    if (this.parent) this.parent.parts = this.parent.parts.filter((other) => other !== this);
    this.parent = null;
  }
  replaceChildren() { for (const part of this.parts) part.remove(); }
  setAttribute(name: "viewBox", value: string) { this[name] = value; }
}

type Told = (entries: { target: Thing }[]) => void;
const observers = new Map<Told, Set<Thing>>();

/** It gets another size, and whoever watches it hears of that. */
export function resize(thing: Thing, size: Size) {
  Object.assign(thing, size);
  for (const [tell, watched] of observers) if (watched.has(thing)) tell([{ target: thing }]);
}

/** As the window hears it. */
export const press = (target: Thing, type = "click") => window.dispatchEvent(Object.defineProperty(new Event(type), "target", { value: target }));

/** The wheel or a finger on an element, at a point of it. */
export const touch = (thing: Thing, target: Thing, type: string, more: object) =>
  thing.dispatchEvent(Object.assign(Object.defineProperty(new Event(type, { cancelable: true }), "target", { value: target }), { clientX: thing.width / 2, clientY: thing.height / 2 }, more));

/** Lets time go by, with everything that was planned for it. */
export const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A page with a list and, beside it, a map of this size. */
export function openPage({ height, width }: Size) {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new Thing(), { activeElement: null, createElement: () => new Thing() }));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  vi.stubGlobal("ResizeObserver", class {
    constructor(private tell: Told) { observers.set(tell, new Set()); }
    disconnect() { observers.delete(this.tell); }
    observe(thing: Thing) { observers.get(this.tell)!.add(thing); setTimeout(() => resize(thing, thing)); }
    unobserve(thing: Thing) { observers.get(this.tell)?.delete(thing); }
  });
  const [all, base, button, list, root, streets] = [new Thing(), new Thing(), new Thing(), new Thing(), new Thing(width, height), new Thing()];
  root.append(base, streets, button);
  all.append(list, root);
  return { all, base, button, list, root, streets };
}

export function closePage() {
  observers.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
}

type Words = { originalEvent?: Event; ours?: boolean };
type Listener = (event: Words) => void;

/**
 * A street map with the rules of Mapbox GL 3.24, read in its source and seen in a browser. A move that begins first ends the
 * one before, whose end is told at once and with the words it was begun with. A drag that is cut off never tells its end.
 */
export class Streets implements Camera {
  /** The one that was made last, and how long it takes to load. Null: it refuses. */
  static last: Streets | null = null;
  static takes: number | null = 100;
  center: LngLat;
  zoom: number;
  /** What can turn it. */
  turnedBy = ["fingers", "keys"];
  keyboard = { disableRotation: () => { this.turnedBy = this.turnedBy.filter((one) => one !== "keys"); } };
  touchZoomRotate = { disableRotation: () => { this.turnedBy = this.turnedBy.filter((one) => one !== "fingers"); } };
  private held = false;
  private heard: [type: string, listener: Listener][] = [];
  private moving: { timer: ReturnType<typeof setInterval>; words: Words } | null = null;
  private surface = new Thing();

  constructor({ center, container, zoom }: Camera & { container: Thing }) {
    if (Streets.takes === null) throw new Error("This browser cannot draw the street map.");
    [this.center, this.zoom] = [center, zoom];
    container.append(this.surface);
    setTimeout(() => { this.tell("style.load"); this.tell("load"); }, Streets.takes);
    Streets.last = this;
  }
  private tell(type: string, words: Words = {}) { for (const [name, listener] of this.heard) if (name === type) listener(words); }
  private set({ center, zoom }: Camera, words: Words) {
    [this.center, this.zoom] = [center, zoom];
    this.tell("move", words);
  }
  easeTo({ center = this.center, duration, zoom = this.zoom }: Partial<Camera> & { duration: number }, words: Words = {}) {
    this.stop();
    // One that has begun inside that end is replaced, and tells nothing.
    if (this.moving) clearInterval(this.moving.timer);
    const [from, since] = [{ center: this.center, zoom: this.zoom }, Date.now()];
    const between = (start: number, end: number, part: number) => start + (end - start) * part;
    const step = () => {
      const part = duration ? Math.min((Date.now() - since) / duration, 1) : 1;
      this.set({ center: [between(from.center[0], center[0], part), between(from.center[1], center[1], part)], zoom: between(from.zoom, zoom, part) }, words);
      if (part === 1) this.end();
    };
    this.moving = { timer: setInterval(step, 16), words };
    if (!duration) step();
  }
  private end() {
    if (!this.moving) return;
    const { timer, words } = this.moving;
    clearInterval(timer);
    this.moving = null;
    this.tell("moveend", words);
  }
  stop() { this.held = false; this.end(); }
  resize(words?: Words) {
    if (this.moving) return;
    this.tell("move", words);
    this.tell("moveend", words);
  }
  /** A finger comes down on it, moves it to there and lets go, and it glides on. */
  press() { this.end(); this.held = true; }
  drag(center: LngLat) {
    if (!this.held) return;
    this.end();
    this.set({ center, zoom: this.zoom }, { originalEvent: new Event("mousemove") });
  }
  letGo(center?: LngLat) {
    if (!this.held) return;
    this.held = false;
    if (center) this.easeTo({ center, duration: 900 }, { originalEvent: new Event("mouseup") });
  }
  get still() { return !this.moving; }
  getCanvasContainer() { return this.surface; }
  getCenter() { const [lng, lat] = this.center; return { lat, lng }; }
  getZoom() { return this.zoom; }
  on(type: string, listener: Listener) { this.heard.push([type, listener]); }
  remove() { this.stop(); this.surface.remove(); }
  // How it looks does not matter here.
  addImage() {}
  addLayer() {}
  addSource() {}
  getFilter() { return null; }
  getSource() { return { setData: () => {} }; }
  getStyle() { return { layers: [] }; }
  setFilter() {}
  setLayoutProperty() {}
}
