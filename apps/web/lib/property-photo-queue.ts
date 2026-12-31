import { UploadError, type SavedPhoto } from "./direct-upload";
import type { ReadyPhoto } from "./property-photo-file";
import { needsLogin } from "./refusals";

/** So many travel at the same time: more would only share the same connection. */
const AT_ONCE = 3;
/** What is wrong with the connection or the account, and not with this file. The others wait then instead of failing one by one. */
const concernsAll = (code: string) => needsLogin(code) || ["RATE_LIMITED", "UNAVAILABLE"].includes(code);
/** An outage passes, and nobody sits in front of forty photos to press "Go on". */
const OUTAGE_MS = 30_000;

export type PhotoUpload = {
  /** Why it was not taken, once it has failed. */
  error: UploadError | null;
  id: string;
  name: string;
  preview: string | null;
  state: "failed" | "sending" | "waiting";
};
type PhotoUploads = { items: readonly PhotoUpload[]; /** Why nothing moves. */ paused: { code: string; message: string } | null };

type Send = (options: { file: Blob; id: string; name: string; onProgress: (part: number) => void; order: number; signal: AbortSignal }) => () => Promise<SavedPhoto>;
type Options = {
  offline?: () => boolean;
  onArrived: (photo: SavedPhoto) => void;
  /** Nothing is on its way any more. */
  onIdle: () => void;
  prepare: (file: File) => Promise<ReadyPhoto>;
  send: Send;
};

/** Photos on their way, a few at a time, each with its own progress and its own mistake. One bad file never holds up the others. */
export function createPhotoQueue({ offline = () => !navigator.onLine, onArrived, onIdle, prepare, send }: Options) {
  const files = new Map<string, { file: File; order: number; part: number; send?: () => Promise<SavedPhoto>; stop: AbortController }>();
  const listeners = new Set<() => void>();
  let now: PhotoUploads = { items: [], paused: null };
  /** Only ever one: every photo that fails in an outage would otherwise bring its own. */
  let later: ReturnType<typeof setTimeout> | undefined;

  const tell = () => { for (const listener of listeners) listener(); };
  function publish(next: Partial<PhotoUploads>) {
    now = { ...now, ...next };
    tell();
  }
  const change = (id: string, change: Partial<PhotoUpload>) => publish({ items: now.items.map((item) => (item.id === id ? { ...item, ...change } : item)) });
  const without = (id: string) => now.items.filter((item) => item.id !== id);

  function next() {
    if (now.paused) return;
    const free = AT_ONCE - now.items.filter(({ state }) => state === "sending").length;
    const waiting = now.items.filter(({ state }) => state === "waiting").slice(0, free);
    for (const { id } of waiting) void run(id);
  }

  async function run(id: string) {
    const entry = files.get(id)!;
    const { file, order, stop } = entry;
    entry.part = 0;
    change(id, { error: null, state: "sending" });
    try {
      if (!entry.send) {
        const ready = await prepare(file);
        if (stop.signal.aborted) return;
        if (ready.preview) change(id, { preview: ready.preview });
        entry.send = send({ file: ready.file, id, name: file.name, onProgress: (part) => { entry.part = part; tell(); }, order, signal: stop.signal });
      }
      const photo = await entry.send();
      if (stop.signal.aborted) return;
      files.delete(id);
      onArrived(photo);
      publish({ items: without(id) });
    } catch (thrown) {
      if (stop.signal.aborted) return;
      const error = thrown instanceof UploadError ? thrown : new UploadError("This photo could not be sent.", { again: true });
      const { code, message } = error;
      if (concernsAll(code) || (code === "CONNECTION" && offline())) {
        const outage = code === "UNAVAILABLE";
        change(id, { state: "waiting" });
        publish({ paused: { code, message: outage ? "LiberDoor can't be reached right now. It goes on by itself." : message } });
        if (outage) { clearTimeout(later); later = setTimeout(wake, OUTAGE_MS); }
        return;
      }
      change(id, { error, state: "failed" });
    }
    settle();
  }

  function settle() {
    next();
    if (!now.items.some(({ state }) => state !== "failed")) onIdle();
  }

  function restart(ids: string[]) {
    publish({ items: now.items.map((item) => (ids.includes(item.id) ? { ...item, error: null, state: "waiting" } : item)), paused: null });
    next();
  }

  /** The connection is back, or somebody is back at the page: whatever stopped may work by now. Only a limit takes its time. */
  function wake() {
    const lost = now.items.filter(({ error }) => error?.code === "CONNECTION").map(({ id }) => id);
    if (now.paused?.code !== "RATE_LIMITED" && (now.paused || lost.length)) restart(lost);
  }

  return {
    /** `first` is the place of the first one among the photos that are there already. */
    add(chosen: readonly { file: File; id: string }[], first: number) {
      const items = chosen.map(({ file, id }, index): PhotoUpload => {
        files.set(id, { file, order: first + index, part: 0, stop: new AbortController() });
        return { error: null, id, name: file.name, preview: null, state: "waiting" };
      });
      publish({ items: [...now.items, ...items] });
      next();
    },
    /** Takes some out, whatever they are doing. */
    drop(ids: string[]) {
      const moving = now.items.some(({ id, state }) => ids.includes(id) && state !== "failed");
      const why = now.paused?.code ?? "";
      for (const id of ids) {
        files.get(id)?.stop.abort();
        files.delete(id);
      }
      const items = now.items.filter(({ id }) => !ids.includes(id));
      // Without one that waits there is nothing a pause could hold up.
      publish({ items, paused: items.some(({ state }) => state === "waiting") ? now.paused : null });
      // One that had failed changes nothing for the others, or for the page. And without a session or a connection the page is not
      // read again: that would lead away from what is typed on it.
      if (moving && why !== "CONNECTION" && !needsLogin(why)) settle();
    },
    /**
     * How far one is, from 0 to 1. After 1 the server looks into it. Not a part of `snapshot()`: it changes many times a second,
     * and only the tile that shows it is to be drawn again.
     */
    part: (id: string) => files.get(id)?.part ?? 0,
    /** Goes on after a pause. */
    resume: () => { if (now.paused) restart([]); },
    /** Sends one again, or everything that may work a second time. */
    retry: (id?: string) => restart(now.items.filter((item) => (id ? item.id === id : item.error?.again)).map((item) => item.id)),
    snapshot: () => now,
    /** Takes everything out: the page is gone, or these are photos of another home. */
    stop() {
      for (const { stop } of files.values()) stop.abort();
      files.clear();
      publish({ items: [], paused: null });
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    wake,
  };
}
