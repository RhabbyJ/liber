import { vi } from "vitest";
import type { ChangedMarks, MarkChange, Marks } from "../../server/search/marks";

// A browser and a server for the tests of marks and notes. The server keeps what marks.ts on the server keeps, for each
// person who is logged in; `other()` is the same person on another device.

type Row = Marks & { markedAt?: string };
const NOTHING: Row = { changedAt: null, hidden: false, note: null, saved: false, viewedAt: null };

export const server = {
  delay: 100,
  /** What the browser is told instead, once or until it is taken back. */
  mode: "up" as "down" | "silent" | "up",
  /** Who is logged in. "" for nobody. */
  person: "A",
  /** Every request, in the order they were sent. */
  posts: [] as ({ id: string } & MarkChange)[],
  rows: new Map<string, Row>(),
};
export const said: { action?: { href?: string; label: string; onClick?: () => void }; about?: string; text: string }[] = [];
export const tab = { listeners: [] as (() => void)[], online: true, person: "A" };

/** Somebody else logs in in the same tab. As in lib/whose-tab.ts, everything is forgotten before the new one is there. */
export function enter(person: string) {
  for (const listener of tab.listeners) listener();
  server.person = tab.person = person;
}

const keyOf = (id: string) => `${server.person} ${id}`;
/** What a page that is read now says. */
export function read(id: string): Marks {
  const { changedAt, hidden, note, saved, viewedAt } = server.rows.get(keyOf(id)) ?? NOTHING;
  return { changedAt, hidden, note, saved, viewedAt };
}

export function other(id: string, { mark, note, over, since, viewed }: MarkChange): ChangedMarks {
  const row = server.rows.get(keyOf(id)) ?? NOTHING;
  const now = new Date(Math.max(Date.now(), Date.parse(row.changedAt ?? "") + 1 || 0)).toISOString();
  const was = row.saved ? "SAVED" : row.hidden ? "HIDDEN" : "NONE";
  const after: Row = {
    ...row, changedAt: now,
    ...(mark ? { hidden: mark === "HIDDEN", markedAt: mark === was ? row.markedAt : since ?? now, saved: mark === "SAVED" } : {}),
    ...(note !== undefined && (!over || over.includes(row.note ?? "")) ? { note } : {}),
    ...(viewed ? { viewedAt: now } : {}),
  };
  server.rows.set(keyOf(id), after);
  return { ...read(id), ...(mark ? { before: was !== "NONE" && was !== mark ? { at: row.markedAt!, mark: was } : null } : {}) };
}

export const savedAt = (id: string) => (read(id).saved ? server.rows.get(keyOf(id))!.markedAt : null);
export const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
export const happens = (moment: string) => window.dispatchEvent(new Event(moment));

/** Before each test: nobody has done anything yet, and the clock stands still. Modules have to be loaded anew afterwards. */
export function startAnew() {
  vi.useFakeTimers({ now: new Date("2026-12-24T20:00:00Z") });
  vi.resetModules();
  Object.assign(server, { delay: 100, mode: "up", person: "A", posts: [], rows: new Map() });
  Object.assign(tab, { listeners: [], online: true, person: "A" });
  said.length = 0;
  const kept = new Map<string, string>();
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null, removeItem: (key: string) => void kept.delete(key), setItem: (key: string, value: string) => void kept.set(key, value),
  };
  // Like the browser's own, it lists its keys as properties of its own.
  vi.stubGlobal("localStorage", new Proxy(storage, { getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }), ownKeys: () => [...kept.keys()] }));
  openTab();
}

/** The window and what the browser does for it. A second call is a reload: what is stored stays. */
export function openTab() {
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal("location", { pathname: "/saved", search: "" });
  vi.stubGlobal("navigator", { get onLine() { return tab.online; } });
  vi.stubGlobal("fetch", async (address: string, { body, headers }: { body: string; headers: Record<string, string> }) => {
    const [, kind, place, inviteId] = address.split("/");
    const id = kind === "buyer" ? `home/${inviteId}` : place!; // as notes.ts calls them
    const change = JSON.parse(body) as MarkChange;
    const { mode, person } = server;
    server.posts.push({ id, ...change });
    await new Promise((done) => setTimeout(done, server.delay));
    if (mode === "down") throw new TypeError("Failed to fetch");
    if (!person) return { ok: false, type: "opaqueredirect" };
    if (headers["x-liber-person"] !== person) return { json: async () => ({ code: "OTHER_PERSON", error: "You're logged in with another account now. Load this page again." }), ok: false, type: "basic" };
    const answer = other(id, change);
    if (mode === "silent") throw new TypeError("The answer got lost");
    return { json: async () => answer, ok: true, type: "basic" };
  });
}
