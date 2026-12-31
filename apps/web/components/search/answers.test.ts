import { EMPTY_SEARCH, type SearchQuery } from "@liber/validators";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchAnswer } from "../../lib/search-answer";
import { answerKey, arePinsFresh, ask, isAnswerFresh, keep, keptAnswer, keptPins, outdate, ownerOf, pinsKey } from "./answers";

/** When somebody was hidden or brought back last, on whichever page. */
const marks = vi.hoisted(() => ({ recounted: 0 }));
vi.mock("../buyer/marks", () => ({ recountedAt: () => marks.recounted }));

const search = (patch: Partial<SearchQuery>): SearchQuery => ({ ...EMPTY_SEARCH, ...patch });
const found = (total: number, pins: SearchAnswer["pins"] = null) => ({ all: total, cards: null, pins, total, viewer: null }) as SearchAnswer;
type Asked = { headers: Record<string, string>; signal: AbortSignal };
const answers = (respond: (address: string, asked: Asked) => Promise<Response>) => vi.stubGlobal("fetch", respond);
const viewer = { full: false, id: null };

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("what the browser remembers of a search", () => {
  it("shares the pins between pages, orders, areas and pieces of the map, but not between filters or people", () => {
    const pins: SearchAnswer["pins"] = [];
    keep("me", search({ beds: 3 }), found(4, pins));
    expect(keptPins(pinsKey("me", search({ area: "pasadena", beds: 3, map: [-118.3, 34, -118, 34.3], page: 2, sort: "new" })))).toBe(pins);
    expect(keptPins(pinsKey("me", search({ beds: 4 })))).toBeUndefined();
    expect(keptPins(pinsKey("guest", search({ beds: 3 })))).toBeUndefined();
    expect(keptAnswer(answerKey("me", search({ beds: 3, page: 2 })))).toBeUndefined();
  });

  it("shows nobody the previews from before they were approved", () => {
    keep(ownerOf({ full: false, id: "ann" }), search({ beds: 3 }), found(4));
    expect(keptAnswer(answerKey(ownerOf({ full: false, id: "ann" }), search({ beds: 3 })))?.total).toBe(4);
    for (const other of [{ full: true, id: "ann" }, { full: false, id: "bob" }, viewer]) expect(keptAnswer(answerKey(ownerOf(other), search({ beds: 3 })))).toBeUndefined();
  });

  it("never lets an older answer take the place of a newer one", () => {
    const query = search({ beds: 5 });
    keep("me", query, found(9), 2_000);
    keep("me", query, found(1), 1_000);
    expect(keptAnswer(answerKey("me", query))?.total).toBe(9);
    // Not after something was changed either: the page of two steps back is no news.
    outdate();
    keep("me", query, found(1), 1_000);
    expect([keptAnswer(answerKey("me", query))?.total, isAnswerFresh(answerKey("me", query))]).toEqual([9, false]);
  });

  it("asks again after a minute, or when something was changed", () => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(1); // the test before has just said that everything is out of date
    const query = search({ beds: 6 });
    keep("me", query, found(9, []));
    const fresh = () => [isAnswerFresh(answerKey("me", query)), arePinsFresh(pinsKey("me", query))];
    expect(fresh()).toEqual([true, true]);
    outdate();
    expect(fresh()).toEqual([false, false]);
    expect(keptAnswer(answerKey("me", query))?.total).toBe(9);
    vi.advanceTimersByTime(1);
    keep("me", query, found(9, []));
    expect(fresh()).toEqual([true, true]);
    vi.advanceTimersByTime(61_000);
    expect(fresh()).toEqual([false, false]);
  });

  it("asks again once somebody was hidden or brought back, also on another page and before Back", () => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(1);
    const query = search({ beds: 7 });
    keep("me", query, found(9, []));
    const fresh = () => [isAnswerFresh(answerKey("me", query)), arePinsFresh(pinsKey("me", query))];
    expect(fresh()).toEqual([true, true]);
    marks.recounted = Date.now();
    expect(fresh()).toEqual([false, false]);
    vi.advanceTimersByTime(1);
    keep("me", query, found(10, []));
    expect(fresh()).toEqual([true, true]);
  });

  it("asks again for whatever was found before a page that was made just now, and not for that page", () => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(10);
    const [before, page] = [search({ beds: 8 }), search({ beds: 9 })];
    keep("me", before, found(9));
    vi.advanceTimersByTime(10);
    outdate(Date.now() - 1);
    keep("me", page, found(9));
    expect([before, page].map((query) => isAnswerFresh(answerKey("me", query)))).toEqual([false, true]);
  });

  it("keeps only the latest searches", () => {
    for (let price = 1; price <= 60; price += 1) keep("many", search({ price }), found(price));
    expect(keptAnswer(answerKey("many", search({ price: 5 })))).toBeUndefined();
    expect(keptAnswer(answerKey("many", search({ price: 60 })))?.total).toBe(60);
  });
});

describe("asking the server", () => {
  const signal = new AbortController().signal;
  beforeEach(() => { vi.stubGlobal("navigator", { onLine: true }); });

  it("asks for pins only when they are needed, and for one place when a pin was pressed", async () => {
    const asked: string[] = [];
    answers(async (address) => { asked.push(address); return Response.json(found(1)); });
    await ask(search({ beds: 3 }), { signal, viewer, withPins: true });
    await ask(search({ beds: 3, page: 2 }), { signal, viewer });
    await ask(search({}), { at: ["pasadena", "91101"], signal, viewer });
    expect(asked).toEqual(["/api/search?beds=3", "/api/search?beds=3&page=2&list=1", "/api/search?at=pasadena,91101"]);
  });

  it("says what happened in words", async () => {
    answers(async () => Response.json({ error: "That was a lot of searches. Try again in 5 minutes." }, { status: 429 }));
    expect(await ask(search({}), { signal, viewer })).toEqual({ message: "That was a lot of searches. Try again in 5 minutes.", ok: false });
    for (const broken of [new Response("<html>", { status: 502 }), Response.json({ code: "FAILED", error: "Something went wrong on our side. Try again." }, { status: 500 })]) {
      answers(async () => broken);
      expect(await ask(search({}), { signal, viewer })).toEqual({ message: "Something went wrong on our side.", ok: false });
    }
    answers(async () => { throw new TypeError("Failed to fetch"); });
    expect(await ask(search({}), { signal, viewer })).toEqual({ message: "LiberDoor didn't answer.", ok: false });
  });

  it("gives nothing to a page that was made for somebody else, or before they were approved", async () => {
    const [ann, bob] = [{ full: true, id: "ann" }, { full: true, id: "bob" }];
    // The server refuses by the person of the page …
    answers(async (_, { headers }) => (headers["x-liber-person"] === "ann" ? Response.json({ ...found(1), cards: [], viewer: "ann" }) : Response.json({ code: "OTHER_PERSON", error: "Load this page again." }, { status: 409 })));
    expect(await ask(search({}), { signal, viewer: ann })).toMatchObject({ answer: { viewer: "ann" }, ok: true });
    expect(await ask(search({}), { signal, viewer: bob })).toBeNull();
    // … and cannot know it when nobody was logged in, nobody is any more, or an account was approved.
    for (const [page, now] of [[{ full: false, id: null }, ann], [ann, { full: false, id: null }], [{ full: false, id: "ann" }, ann], [ann, { full: false, id: "ann" }]]) {
      answers(async () => Response.json({ ...found(1), cards: now.full ? [] : null, viewer: now.id }));
      expect(await ask(search({}), { signal, viewer: page })).toBeNull();
    }
  });

  it("waits for a connection, also when it gets lost on the way", async () => {
    const [browser, network] = [new EventTarget(), { onLine: false }];
    vi.stubGlobal("window", browser);
    vi.stubGlobal("navigator", network);
    let asked = 0;
    answers(async () => {
      asked += 1;
      if (asked > 1) return Response.json(found(3));
      network.onLine = false;
      throw new TypeError("Failed to fetch");
    });
    const later = () => new Promise((resolve) => setTimeout(resolve));
    const back = async () => { network.onLine = true; browser.dispatchEvent(new Event("online")); await later(); };
    const waiting = ask(search({}), { signal, viewer });
    await later();
    expect(asked).toBe(0);
    await back();
    expect(asked).toBe(1);
    await back();
    expect(await waiting).toMatchObject({ answer: { total: 3 }, ok: true });
  });

  it("asks nothing for somebody who has gone on meanwhile", async () => {
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("navigator", { onLine: false });
    const asked = vi.fn();
    answers(async (_, { signal: stopped }) => { stopped.throwIfAborted(); asked(); return Response.json(found(1)); });
    const gone = new AbortController();
    const waiting = ask(search({}), { signal: gone.signal, viewer });
    gone.abort();
    expect((await waiting)?.ok).toBe(false);
    expect(asked).not.toHaveBeenCalled();
  });

  it("gives up after fifteen seconds", async () => {
    vi.useFakeTimers();
    answers((_, { signal: stopped }) => new Promise((_, reject) => { stopped.addEventListener("abort", () => reject(new Error("Aborted."))); }));
    const waiting = ask(search({}), { signal, viewer });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await waiting).toEqual({ message: "LiberDoor didn't answer.", ok: false });
  });
});
