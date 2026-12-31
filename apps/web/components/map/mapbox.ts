/** The few parts of Mapbox GL JS our maps use. It comes from Mapbox's own server, and only once the map can be seen. */
export type StreetMap = {
  addImage(id: string, image: { data: Uint8Array; height: number; width: number }): void;
  addLayer(layer: object, before?: string): void;
  addSource(id: string, source: object): void;
  easeTo(camera: object, event?: object): void;
  getCanvasContainer(): HTMLElement;
  getCenter(): { lat: number; lng: number };
  getFilter(layer: string): unknown;
  getSource(id: string): { setData(data: object): void } | undefined;
  getStyle(): { layers: { id: string; type: string }[] };
  getZoom(): number;
  keyboard: { disableRotation(): void };
  on(type: string, listener: (event: { originalEvent?: Event; ours?: boolean }) => void): void;
  remove(): void;
  resize(event?: object): void;
  setFilter(layer: string, filter: unknown): void;
  setLayoutProperty(layer: string, name: string, value: string): void;
  setPaintProperty(layer: string, name: string, value: unknown): void;
  stop(): void;
  touchZoomRotate: { disableRotation(): void };
};
type Library = {
  accessToken: string;
  Map: new (options: object) => StreetMap;
  Marker: new (options: { color: string }) => { setLngLat(at: readonly [number, number]): { addTo(map: StreetMap): void } };
  supported?: () => boolean;
};
declare global {
  interface Window { mapboxgl?: Library }
}

/** How every street map of LiberDoor looks. */
export const STREETS = "mapbox://styles/mapbox/streets-v12";
const FILES = "https://api.mapbox.com/mapbox-gl-js/v3.24.0/mapbox-gl";
const TIMEOUT_MS = 15_000;
let loading: Promise<Library> | null = null;

/** Loads the library once. A failed try leaves nothing behind, so the next one starts anew. */
export function loadMapbox() {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function load() {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (!token) throw new Error("There is no key for the street map.");
  await Promise.all([
    added(Object.assign(document.createElement("link"), { href: `${FILES}.css`, rel: "stylesheet" })),
    added(Object.assign(document.createElement("script"), { async: true, src: `${FILES}.js` })),
  ]);
  const library = window.mapboxgl;
  if (!library || library.supported?.() === false) throw new Error("This browser cannot draw the street map.");
  library.accessToken = token;
  return library;
}

/** Resolves once the map can be looked at. `dress` adds what is ours before its first picture. Later errors, a missing tile for example, do not matter. */
export function drawn(map: StreetMap, signal: AbortSignal, dress?: () => void) {
  return new Promise<void>((resolve, reject) => {
    let styled = false;
    map.on("style.load", () => {
      if (signal.aborted) return;
      try {
        dress?.();
        styled = true;
      } catch (error) {
        reject(error as Error);
      }
    });
    map.on("load", () => resolve());
    map.on("error", () => { if (!styled) reject(new Error("The street map refused.")); });
    setTimeout(() => (styled ? resolve() : reject(new Error("The street map did not answer."))), 20_000);
    signal.addEventListener("abort", () => resolve());
  });
}

const added = (tag: HTMLElement) => new Promise<void>((resolve, reject) => {
  const fail = () => { tag.remove(); reject(new Error("The street map did not load.")); };
  const timer = setTimeout(fail, TIMEOUT_MS);
  tag.addEventListener("load", () => { clearTimeout(timer); resolve(); });
  tag.addEventListener("error", () => { clearTimeout(timer); fail(); });
  document.head.append(tag);
});
