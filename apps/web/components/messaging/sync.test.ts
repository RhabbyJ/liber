import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Chat, Line } from "./chat";
import { A, B, C, chat, closeBrowser, later, line, list, openBrowser, refusal, thread, type Browser, type Page } from "./browser.test-helper";

let browser: Browser;
let page: Page;
let stop = () => {};
/** How things stand at the server, whatever this page knows about them. */
let chats: Record<string, Partial<Chat>>;
let lines: Record<string, Line[]>;
/** How long the server takes for an answer. */
let slow: number;

const lost = () => { throw new TypeError("Failed to fetch"); };
const lastOf = (id: string) => lines[id]!.at(-1)!.seq;
const row = (id: string) => chat(id, { lastSeq: lastOf(id), ...chats[id] });
const inTab: Record<string, (chat: Chat) => boolean> = {
  all: ({ archived }) => !archived, archived: ({ archived }) => archived, unread: ({ archived, muted, unread }) => unread > 0 && !archived && !muted,
};
async function answer(path: string, body?: unknown) {
  const { pathname, searchParams } = new URL(path, "http://liber");
  const id = pathname.split("/")[3];
  const said = () => {
    if (!id) {
      const ids = searchParams.get("ids")?.split(",");
      return list(ids ? ids.filter((one) => one in chats).map(row) : Object.keys(chats).map(row).filter(inTab[searchParams.get("tab")!]!));
    }
    if (body) return { at: new Date().toISOString() };
    if (!lines[id]) return refusal(404, "NOT_FOUND", "This is no longer available.");
    const [after, around, before] = ["after", "around", "before"].map((name) => (searchParams.has(name) ? Number(searchParams.get(name)) : undefined));
    const part = lines[id].filter(({ seq }) => seq > (after ?? (around ?? 2) - 2) && seq < (before ?? (around ?? Infinity) + 2)).slice(before ? -2 : 0);
    const next = chats[id]?.state?.kind === "ended" ? "ASK" : null;
    return { ...thread(part, chats[id], id), chat: row(id), more: after === undefined && part.length > 0 && part[0]!.seq > lines[id][0]!.seq, next };
  };
  // The answer is as old as the moment in which the server has read it.
  const now = said();
  if (slow) await new Promise((go) => { setTimeout(go, slow); });
  return now;
}
const asked = () => browser.asked.splice(0).map(({ path }) => path.replace("/api/conversations", ""));
const shown = (tab: "all" | "archived" | "unread") => page.rowsOf(page.known(), tab).map(({ id, unread }) => [id, unread]);
const words = (id = A) => page.known().threads[id]!.lines.at(-1)!.text;

/** Somebody has the list and the first chat open, with the live connection. */
async function open() {
  page.setLiveConnected(true);
  page.showTab("all");
  page.openThread(A);
  stop = page.keepCurrent();
  await later(100);
  asked();
}

beforeEach(async () => {
  browser = openBrowser();
  browser.answer = answer;
  [chats, lines, slow] = [{ [A]: {}, [B]: {} }, { [A]: [line(3), line(4)], [B]: [line(4)] }, 0];
  page = await browser.load();
});
afterEach(() => { stop(); stop = () => {}; closeBrowser(); });

describe("a chat that a page opens", () => {
  it("shows what the page brings, which counts once", async () => {
    const first = Promise.resolve(thread([...lines[A]!]));
    const leave = page.openWith(A, first);
    await later(0);
    expect([asked(), words()]).toEqual([[], "Line 4"]);
    leave();
    lines[A]!.push(line(5));
    page.openWith(A, first);
    await later(0);
    expect([asked(), words()]).toEqual([[`/${A}?after=4`], "Line 5"]);
  });

  it("is read by itself when the page broke off on its way", async () => {
    const first = Promise.reject(new Error("Connection closed."));
    page.openWith(A, first);
    await later(0);
    expect(await page.broughtBy(first)).toBeUndefined();
    expect([asked(), words()]).toEqual([[`/${A}`], "Line 4"]);
  });

  it("is not asked for when the page says that it is not this person's", async () => {
    page.openWith(A, Promise.resolve(null));
    await later(0);
    expect([asked(), page.known().problems[A]?.gone]).toEqual([[], true]);
  });
});

describe("what the live connection announces", () => {
  it("is read at once, and only what is new of it", async () => {
    await open();
    lines[A]!.push(line(5, { text: "The gate is open" }));
    // Several hints about one event arrive together.
    page.sendLiveHint({ conversationId: A, kind: "message", seq: 5 });
    page.sendLiveHint({ conversationId: A, kind: "message", seq: 5 });
    await later(60);
    expect(asked()).toEqual([`/${A}?after=4`]);
    expect(words()).toBe("The gate is open");
  });

  it("is not read when it is here already, but in any case when nobody says which line it is about", async () => {
    await open();
    page.sendLiveHint({ conversationId: A, kind: "message", seq: 4 });
    await later(2_000);
    expect(asked()).toEqual([]);
    page.sendLiveHint({ conversationId: A, kind: "message" });
    await later(60);
    expect(asked()).toEqual([`/${A}?after=4`]);
  });

  it("is not everything: what can be done once an invite has run out is asked for before a line tells of its end", async () => {
    chats[A] = { answered: false, state: { kind: "waiting", replyBy: "2026-12-24T18:00:10.000Z" } };
    await open();
    chats[A] = { answered: false, state: { at: "2026-12-24T18:00:10.000Z", kind: "ended", reason: "EXPIRED" } };
    await later(36_000);
    expect(page.known().threads[A]!.next).toBe("ASK");
    asked();
    await later(72_000);
    expect(asked()).toEqual(["?tab=all", "?tab=all"]);
  });

  it("changes only the row of a chat that nobody has opened", async () => {
    await open();
    lines[B]!.push(line(5));
    chats[B] = { unread: 1 };
    page.sendLiveHint({ conversationId: B, kind: "message", seq: 5 });
    await later(60);
    expect(asked()).toEqual([`?ids=${B}`]);
    expect(shown("unread")).toEqual([[B, 1]]);
  });

  it("asks for the row when the chat was read in another window, not when it was read in this one", async () => {
    await open();
    page.sendLiveHint({ conversationId: A, kind: "read", seq: 4 });
    await later(60);
    expect(asked()).toEqual([]);
    chats[A] = { readSeq: 3 };
    page.sendLiveHint({ conversationId: A, kind: "read", seq: 3 });
    await later(60);
    expect(asked()).toEqual([`?ids=${A}`]);
  });

  it("shows as unread what was marked so in another window, although it has been on this screen", async () => {
    chats[A] = { readSeq: 2, unread: 2 };
    await open();
    page.sawUpTo(A, 4);
    await later(1_000);
    chats[A] = { readSeq: 3, unread: 1 };
    page.sendLiveHint({ conversationId: A, kind: "read", seq: 3 });
    await later(60);
    expect(shown("unread")).toEqual([[A, 1]]);
  });

  it("waits for the answer of what was sent from here, which tells the same", async () => {
    await open();
    browser.answer = async (path, body) => {
      if (!path.endsWith("/messages")) return answer(path, body);
      lines[A]!.push(line(-5, { clientId: body!.clientMessageId, text: body!.body }));
      await new Promise((go) => { setTimeout(go, 800); });
      return { line: lines[A]!.at(-1) };
    };
    page.send(A, "On my way");
    await later(100);
    page.sendLiveHint({ conversationId: A, kind: "message", seq: 5 });
    await later(3_000);
    expect(asked()).toEqual([`/${A}/messages`]);
    expect(words()).toBe("On my way");
  });
});

describe("what nobody has announced", () => {
  it("is found by looking twice a minute, and the open chat is only read when its row tells of more", async () => {
    await open();
    await later(36_000);
    expect(asked()).toEqual(["?tab=all"]);
    lines[A]!.push(line(5, { text: "The gate is open" }));
    await later(36_000);
    expect(asked()).toEqual(["?tab=all", `/${A}?after=4`]);
    expect(words()).toBe("The gate is open");
  });

  it("is looked for more often as soon as the live connection is gone", async () => {
    await open();
    page.setLiveConnected(false);
    page.sendLiveHint({ kind: "lost" });
    expect(asked()).toEqual([]);
    lines[A]!.push(line(5, { text: "The gate is open" }));
    await later(12_100);
    expect(words()).toBe("The gate is open");
  });

  it("is there at once when the network is back, and what comes next is announced as before", async () => {
    await open();
    browser.network(false);
    browser.answer = (path, body) => (path.endsWith("/messages") ? { line: line(-5, { clientId: body!.clientMessageId }) } : answer(path, body));
    page.send(A, "On my way");
    await later(20_000);
    browser.network(true);
    lines[A]!.push(line(-5));
    await later(3_000);
    lines[A]!.push(line(6, { text: "The gate is open" }));
    page.sendLiveHint({ conversationId: A, kind: "message", seq: 6 });
    await later(100);
    expect(words()).toBe("The gate is open");
  });

  it("also takes rows out of a tab in which they no longer stand", async () => {
    chats[A] = { readSeq: 2, unread: 2 };
    page.showTab("all");
    page.showTab("unread");
    await later(10);
    expect(shown("unread")).toEqual([[A, 2]]);
    // Read on the phone, while this computer was asleep. The other one was archived there.
    [chats[A], chats[B]] = [{}, { archived: true }];
    asked();
    page.showTab("unread");
    await later(10);
    expect(asked()).toEqual(["?tab=unread", `?ids=${A}`]);
    expect(shown("unread")).toEqual([]);
    page.showTab("all");
    await later(10);
    expect([shown("all"), shown("archived")]).toEqual([[[A, 0]], [[B, 0]]]);
  });
});

describe("the search", () => {
  const found = (...ids: string[]) => ids.map((id) => ({ ...chat(id), found: { at: "2026-12-24T17:00:00.000Z", seq: 4, text: "map" } }));
  const ids = () => page.known().search!.found.map(({ id }) => id);

  it("begins with the first page of new words, and goes on after the last one of the same", async () => {
    browser.answer = () => list(found(A, B), `1798131600000_${B}`);
    await page.search("map");
    browser.answer = lost;
    await page.search("maple");
    // What was found for the words before stays until there is an answer.
    expect([ids(), page.known().search]).toMatchObject([[A, B], { problem: { code: "" }, q: "maple", ready: true }]);
    browser.answer = () => list(found(B, C));
    asked();
    await page.search("maple", true);
    expect([asked(), ids()]).toEqual([["?q=maple"], [B, C]]);
    browser.answer = () => list(found(A), `1798131600000_${A}`);
    await page.search("m");
    browser.answer = lost;
    await page.search("m", true);
    browser.answer = () => list(found(C));
    asked();
    await page.search("m", true);
    expect([asked(), ids()]).toEqual([[`?q=m&after=1798131600000_${A}`], [A, C]]);
  });

  it("only shows the answer to the words that were typed last", async () => {
    browser.answer = async (path) => { if (path.endsWith("=m")) await new Promise((go) => { setTimeout(go, 500); }); return list(path.endsWith("=m") ? found(A, B) : found(C)); };
    void page.search("m");
    void page.search("ma");
    await later(1_000);
    expect([ids(), page.known().search!.q]).toEqual([[C], "ma"]);
  });

  it("opens a chat at the line it has found, and from there it goes on in both directions", async () => {
    lines[A] = Array.from({ length: 60 }, (_, index) => line(index + 1));
    page.receiveThread({ ...thread(lines[A].slice(-2), chats[A]), chat: row(A) }, page.takeNumber(), "newest");
    const around = () => page.known().visit?.lines.map(({ seq }) => seq);
    expect(await page.showLine(A, 20)).toBe(true);
    expect([around(), page.known().target]).toMatchObject([[19, 20, 21], { ready: true, seq: 20 }]);
    await page.readOlder(A);
    expect(around()).toEqual([17, 18, 19, 20, 21]);
    // It goes on until the newest part, and then there is only one again.
    expect(await page.readNewer(A)).toBe(true);
    expect([around(), page.known().threads[A]!.lines.length]).toEqual([undefined, 44]);
    // A line that is here already needs no request.
    asked();
    expect(await page.showLine(A, 59)).toBe(true);
    expect(asked()).toEqual([]);
    page.openThread(B);
    expect(page.known().target).toBeNull();
  });

  it("shows what stands around the line that was pressed last, also when the one before it is still on its way", async () => {
    lines[A] = Array.from({ length: 60 }, (_, index) => line(index + 1));
    slow = 500;
    void page.showLine(A, 20);
    await later(100);
    const second = page.showLine(A, 40);
    await later(450);
    expect(page.known().target).toMatchObject({ ready: false, seq: 40 });
    await later(100);
    expect([await second, page.known().visit!.lines.map(({ seq }) => seq)]).toEqual([true, [39, 40, 41]]);
    // What comes after that one arrives when the reader is at another line already.
    slow = 1_500;
    void page.readNewer(A);
    await later(100);
    slow = 100;
    void page.showLine(A, 20);
    await later(2_000);
    expect(page.known().visit!.lines.map(({ seq }) => seq)).toEqual([19, 20, 21]);
  });

  it("opens a chat at its end when the line cannot be read", async () => {
    browser.answer = lost;
    expect(await page.showLine(A, 20)).toBe(false);
    expect(page.known().target).toBeNull();
  });
});

describe("what has been on the screen", () => {
  it("is told after a short pause, once for all of it", async () => {
    chats[A] = { readSeq: 2, unread: 2 };
    await open();
    page.sawUpTo(A, 3);
    page.sawUpTo(A, 4);
    expect(page.known().chats[A]!.unread).toBe(0);
    await later(400);
    expect(browser.asked.map(({ body, path }) => [path, body])).toEqual([[`/api/conversations/${A}/read`, { seq: 4 }]]);
  });

  it("is told with the next look when the server could not be reached", async () => {
    chats[A] = { readSeq: 2, unread: 2 };
    await open();
    browser.network(false);
    page.sawUpTo(A, 4);
    await later(1_000);
    asked();
    browser.network(true);
    await later(100);
    expect(asked()).toContain(`/${A}/read`);
  });
});

describe("a chat that somebody marks as unread", () => {
  it("counts at once, and is not seen again by what is still on the screen for a moment", async () => {
    chats[A] = { readSeq: 2, unread: 2 };
    await open();
    page.sawUpTo(A, 4);
    // Before the server has heard of it.
    expect(await page.changeChat(A, { unread: true })).toBeNull();
    page.sawUpTo(A, 4);
    await later(1_000);
    expect(browser.asked.map(({ body }) => body)).toEqual([{ unread: true }]);
    expect(page.known().chats[A]).toMatchObject({ readSeq: 3, unread: 1 });
    page.openThread(undefined);
    page.openThread(A);
    page.sawUpTo(A, 4);
    expect(page.known().chats[A]).toMatchObject({ readSeq: 4, unread: 0 });
  });

  it("is read again when the server refuses", async () => {
    await open();
    browser.answer = () => refusal(429, "RATE_LIMITED", "Try again in a minute.");
    expect(await page.changeChat(A, { unread: true })).toMatchObject({ code: "RATE_LIMITED" });
    expect(page.known().chats[A]).toMatchObject({ readSeq: 4, unread: 0 });
  });
});

describe("a change", () => {
  it("goes out after what was sent before it, because a message would bring the chat back from the archive", async () => {
    await open();
    browser.answer = async (path, body) => {
      if (path.endsWith("/messages")) await new Promise((go) => { setTimeout(go, 800); });
      return path.endsWith("/messages") ? { line: line(-5, { clientId: body!.clientMessageId }) } : answer(path, body);
    };
    page.send(A, "On my way");
    void page.changeChat(A, { archived: true });
    await later(500);
    expect(asked()).toEqual([`/${A}/messages`]);
    expect(shown("archived")).toEqual([[A, 0]]);
    await later(500);
    expect(asked()).toEqual([`/${A}`]);
    expect(shown("archived")).toEqual([[A, 0]]);
  });

  it("is there at once, and an answer that was on its way does not undo it", async () => {
    await open();
    slow = 1_000;
    page.showTab("all");
    await later(10);
    const muted = page.changeChat(A, { muted: true });
    expect(page.known().chats[A]!.muted).toBe(true);
    await later(2_000);
    expect([await muted, page.known().chats[A]!.muted]).toEqual([null, true]);
  });

  it("is taken back when the server refuses it, with the reason", async () => {
    await open();
    browser.answer = () => refusal(409, "OTHER_PERSON", "You're logged in with another account now. Load this page again.");
    expect(await page.changeChat(A, { archived: true })).toMatchObject({ code: "OTHER_PERSON" });
    expect([page.known().chats[A]!.archived, page.known().reach]).toEqual([false, "out"]);
  });

  it("of a tour is followed by how things stand, also when it came too late", async () => {
    await open();
    browser.answer = (path, body) => (path.includes("/tours/") ? refusal(409, "CONFLICT", "Nora took the times back.") : answer(path, body));
    lines[A]!.push(line(5, { event: "TOUR_CANCELLED" }));
    expect(await page.answerTour(A, "t", { answer: "decline" })).toEqual({ code: "CONFLICT", message: "Nora took the times back." });
    expect(page.known().threads[A]!.lines.at(-1)!.event).toBe("TOUR_CANCELLED");
  });
});

it("asks once for a chat that is not there, and never again", async () => {
  page.openThread(C);
  await later(10);
  expect(page.known().problems[C]).toMatchObject({ gone: true });
  asked();
  page.openThread(C);
  stop = page.keepCurrent();
  await later(60_000);
  expect(asked().filter((path) => path.includes(C))).toEqual([]);
});

it("goes back from the oldest line that is here, also when others were let go while some were on their way", async () => {
  lines[A] = Array.from({ length: 400 }, (_, index) => line(index + 1));
  page.receiveThread({ ...thread(lines[A].slice(100), chats[A]), chat: row(A) }, page.takeNumber(), "newest");
  slow = 500;
  void page.readOlder(A);
  await later(100);
  page.letGo(A);
  void page.readOlder(A);
  await later(1_000);
  expect(asked()).toEqual([`/${A}?before=101`, `/${A}?before=281`]);
  expect(page.known().threads[A]!.lines.slice(0, 3).map(({ seq }) => seq)).toEqual([279, 280, 281]);
});
