// For the tests of what happens in a browser: one tab of it, with a storage, a network, and a server that the test plays.
import { vi } from "vitest";
import type { Chat, ChatPage, Line, Thread } from "./chat";

export const NOW = Date.parse("2026-12-24T18:00:00Z");
const idOf = (digit: string) => `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`;
export const [A, B, C] = [idOf("1"), idOf("2"), idOf("3")];

export const chat = (id: string, more: Partial<Chat> = {}) => ({
  answered: true, archived: false, blocked: false, home: {}, id, last: { at: "2026-12-24T17:00:00.000Z", text: "Hi", you: false }, lastSeq: 4, letter: null,
  mayStartLetter: false, moderatedAt: null, muted: false, newsSeq: more.lastSeq ?? 4, person: { name: "Nora E." }, readSeq: 4, role: "BUYER", state: { kind: "open" },
  toured: null, tours: [], unread: 0, wroteAt: null, ...more,
}) as Chat;

/** The reader's own have a negative number. */
export const line = (number: number, more: Partial<Line> = {}): Line => {
  const seq = Math.abs(number);
  return { at: "2026-12-24T17:00:00.000Z", by: number < 0 ? "me" : "them", id: `line-${seq}`, seq, text: `Line ${seq}`, ...more };
};
export const thread = (lines: Line[], more: Partial<Chat> = {}, id = A): Thread => ({
  at: new Date().toISOString(), chat: chat(id, { lastSeq: lines.at(-1)?.seq ?? 4, ...more }), letters: {}, lines, more: (lines[0]?.seq ?? 1) > 1, next: null, reminder: null,
  tours: [],
});
export const list = (rows: Chat[], next: string | null = null): ChatPage =>
  ({ at: new Date().toISOString(), letters: { open: 0, total: 0 }, next, rows, tours: { ahead: 0, total: 0 } });

/** The server says no. */
export const refusal = (status: number, code: string, error = "", headers = {}) => Response.json({ code, error }, { headers, status });

type Body = { [field: string]: unknown; body?: string; clientMessageId?: string };
type Answer = (path: string, body?: Body) => unknown;

/** Everything of a browser that the messenger uses. `answer` says what the server does: throwing is a lost connection. */
export function openBrowser() {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal("localStorage", Object.defineProperties({} as Record<string, string>, {
    getItem: { value(this: Record<string, string>, key: string) { return this[key] ?? null; } },
    removeItem: { value(this: Record<string, string>, key: string) { delete this[key]; } },
    setItem: { value(this: Record<string, string>, key: string, value: string) { this[key] = value; } },
  }));
  vi.stubGlobal("location", { pathname: "/messages", reload: () => {} });
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  const browser = {
    answer: (() => { throw new TypeError("Failed to fetch"); }) as Answer,
    /** What the page has asked for, in order. */
    asked: [] as { at: number; body?: Body; path: string }[],
    /** A page that has just been loaded knows only what is stored on the computer. */
    async load(person = "maya") {
      vi.resetModules();
      const page = { ...await import("../../lib/live"), ...await import("./state"), ...await import("./sync"), ...await import("./outbox"), ...await import("./unsent") };
      // As the frame does it before anything of the page begins.
      const { enter: belongTo } = await import("../../lib/whose-tab");
      belongTo(person);
      page.enter();
      return { ...page, belongTo };
    },
    network(on: boolean) {
      vi.stubGlobal("navigator", { onLine: on });
      if (on) window.dispatchEvent(new Event("online"));
    },
    /** What was said at the bottom of the screen, and where it leads. */
    said: [] as [words: string, href: string | undefined][],
  };
  vi.doMock("../ui/toast", () => ({ toast: (words: string, action?: { href: string }) => { browser.said.push([words, action?.href]); } }));
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) as Body : undefined;
    browser.asked.push({ at: Date.now() - NOW, body, path });
    if (!navigator.onLine) throw new TypeError("Failed to fetch");
    const said = await browser.answer(path, body);
    // Nobody waits for it any more.
    if (init?.signal?.aborted) throw init.signal.reason;
    return said instanceof Response ? said : Response.json(said);
  }));
  return browser;
}
export type Browser = ReturnType<typeof openBrowser>;
export type Page = Awaited<ReturnType<Browser["load"]>>;

export function closeBrowser() {
  vi.doUnmock("../ui/toast");
  vi.unstubAllGlobals();
  vi.useRealTimers();
}

/** Lets time go by, with everything that was planned for it. */
export const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);
