import { writeSearch, type SearchQuery } from "@liber/validators";
import type { Pin } from "../../lib/map-pins";
import type { SearchAnswer, SearchResult } from "../../lib/search-answer";
import { onPersonChange, PERSON_HEADER } from "../../lib/whose-tab";
import { recountedAt } from "../buyer/marks";
import type { Viewer } from "./use-answers";

/**
 * What the server has answered since the page was loaded, by viewer and address: going back shows it at once. It is
 * only ever filled in the browser.
 */
type Kept<T> = { at: number; value: T };

/** After this an answer is still shown, and asked for again meanwhile. */
const FRESH_MS = 60_000;
const MOST = 50;
const TIMEOUT_MS = 15_000;

const answers = new Map<string, Kept<SearchAnswer>>();
/** The pins are the same for every page, order, area and piece of the map, so they are kept by what remains. */
const pins = new Map<string, Kept<Pin[]>>();
const listeners = new Set<() => void>();
onPersonChange(() => { answers.clear(); pins.clear(); });

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Whose answers they are. What was found before somebody was approved is not what they may see now. */
export const ownerOf = ({ full, id }: Viewer) => `${id ?? "guest"}${full ? "" : " outside"}`;
const withoutPlace = (query: SearchQuery) => writeSearch({ ...query, area: null, map: null, page: 1, sort: null });
export const answerKey = (viewer: string, query: SearchQuery) => `${viewer} ${writeSearch(query)}`;
export const pinsKey = (viewer: string, query: SearchQuery) => `${viewer} ${withoutPlace(query)}`;
/** The price bars count every price, so they are the same for all of them. */
export const barsKey = (query: SearchQuery) => writeSearch({ ...query, page: 1, price: null, sort: null });

export const keptAnswer = (key: string) => answers.get(key)?.value;
export const keptPins = (key: string) => pins.get(key)?.value;
let outdatedAt = 0;
const isFresh = (kept: Kept<unknown> | undefined) => kept !== undefined && kept.at > Math.max(outdatedAt, recountedAt()) && Date.now() - kept.at < FRESH_MS;
export const isAnswerFresh = (key: string) => isFresh(answers.get(key));
export const arePinsFresh = (key: string) => isFresh(pins.get(key));

/** An older answer never takes the place of a newer one. */
export function keep(viewer: string, query: SearchQuery, answer: SearchAnswer, at = Date.now()) {
  const key = answerKey(viewer, query);
  if ((answers.get(key)?.at ?? 0) > at) return;
  put(answers, key, { at, value: answer });
  if (answer.pins) put(pins, pinsKey(viewer, query), { at, value: answer.pins });
  for (const listener of listeners) listener();
}

/** Something changed that the server has to count again. What is known stays on the screen until then. */
export function outdate(at = Date.now()) {
  outdatedAt = at;
}

function put<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  map.set(key, value);
  if (map.size > MOST) map.delete(map.keys().next().value!);
}

/**
 * One search. `at`: only the buyers of these places, for the panel of a pin. Null when `viewer` is no longer who is logged
 * in, or was approved meanwhile: then the page itself has to be made anew. Without a connection it waits for one, like
 * every link, and the frame of the site says so. Next to every message stands a button to try again.
 */
export async function ask(
  query: SearchQuery, { at, signal, viewer, withPins = false }: { at?: string[]; signal: AbortSignal; viewer: Viewer; withPins?: boolean },
): Promise<SearchResult | null> {
  await connected(signal);
  const own = new AbortController();
  const stop = () => own.abort();
  const timer = setTimeout(stop, TIMEOUT_MS);
  signal.addEventListener("abort", stop);
  if (signal.aborted) stop();
  try {
    const address = [writeSearch(query), at ? `at=${at.join(",")}` : withPins ? "" : "list=1"].filter(Boolean).join("&");
    const response = await fetch(`/api/search?${address}`, { headers: { [PERSON_HEADER]: viewer.id ?? "" }, signal: own.signal });
    if (response.status === 409) return null;
    const body = await response.json().catch(() => null) as SearchAnswer | { code?: string; error?: string } | null;
    if (response.ok && body && "total" in body) return body.viewer === viewer.id && (body.cards !== null) === viewer.full ? { answer: body, ok: true } : null;
    return { message: (body && "error" in body && body.code !== "FAILED" && body.error) || "Something went wrong on our side.", ok: false };
  } catch {
    if (navigator.onLine || signal.aborted) return { message: "LiberDoor didn't answer.", ok: false };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
  return ask(query, { at, signal, viewer, withPins }); // the connection was lost meanwhile
}

const connected = (signal: AbortSignal) => new Promise<void>((resolve) => {
  if (navigator.onLine || signal.aborted) return resolve();
  window.addEventListener("online", () => resolve(), { once: true, signal });
  signal.addEventListener("abort", () => resolve(), { once: true });
});
