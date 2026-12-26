import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extendTrail, followTrail, readTrail, rememberTrail } from "./search-trail";
import { enter } from "./whose-tab";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) });
});
afterEach(() => vi.unstubAllGlobals());

describe("the way from one buyer to the next", () => {
  it("knows the neighbors and the place in the whole list", () => {
    rememberTrail({ before: 24, href: "/?page=2", ids: ["a", "b", "c"], label: "Map", total: 40 });
    expect(readTrail("a")).toEqual({ href: "/?page=2", label: "Map", missing: null, next: "b", position: 25, previous: null, total: 40 });
    expect(readTrail("c")).toMatchObject({ next: null, position: 27, previous: "b" });
    expect(readTrail("d")).toBeNull();
  });

  it("knows the list of every step: from the map to a buyer, on to a similar one, and back", () => {
    const [toMap, toMaya] = [(href: string) => href.startsWith("/?"), (href: string) => href.startsWith("/buyers/maya")];
    rememberTrail({ href: "/?area=pasadena", ids: ["maya", "omar"], label: "Map" });
    rememberTrail({ href: "/buyers/maya?home=oak", ids: ["sven", "omar"], label: "Maya R." });
    expect(readTrail("omar")).toMatchObject({ label: "Maya R.", position: 2 });
    expect(readTrail("maya")).toMatchObject({ label: "Map", next: "omar" });
    // Omar stands on both lists. Back decides which one it is.
    expect(readTrail("omar", toMap)).toMatchObject({ label: "Map", previous: "maya" });
    expect(readTrail("sven", toMap)).toBeNull();
    followTrail("/?area=pasadena");
    expect(readTrail("omar")).toMatchObject({ label: "Map" });
    expect(readTrail("omar", toMaya)).toMatchObject({ label: "Maya R." });
    // Another search in the same place takes the place of the last one.
    rememberTrail({ href: "/?area=venice", ids: ["omar"], label: "Map" });
    expect(readTrail("maya")).toBeNull();
  });

  it("goes on through the whole list, page by page, in both directions", async () => {
    const page = (number: number, size = 24) => Array.from({ length: size }, (_, index) => `${number}-${index + 1}`);
    const asked: string[] = [];
    vi.stubGlobal("location", { origin: "https://liber.test" });
    vi.stubGlobal("fetch", async (address: URL) => {
      asked.push(address.pathname + address.search);
      const number = Number(address.searchParams.get("page"));
      if (asked.length === 1) throw new TypeError("Failed to fetch");
      // Somebody moved from the second page to the third meanwhile.
      const ids = number === 3 ? ["2-24", ...page(3, 5)] : page(number);
      return { json: async () => ({ cards: ids.map((id) => ({ id })), close: 3, total: 50 }), ok: true };
    });
    const href = "/?area=pasadena&page=2";
    rememberTrail({ before: 24, href, ids: page(2), label: "Map", request: "/api/search?area=pasadena&page=2&list=1", total: 53 });
    expect(readTrail("2-10")).toMatchObject({ missing: null, position: 34 });
    expect(readTrail("2-21")).toMatchObject({ missing: 3 });
    // Offline nothing is lost, and the next step tries again.
    expect(await extendTrail(href, 3)).toBe(false);
    expect(readTrail("2-24")).toMatchObject({ missing: 3, next: null });
    // Two at once are one question.
    expect(await Promise.all([extendTrail(href, 3), extendTrail(href, 3)])).toEqual([true, true]);
    expect(asked).toEqual(Array(2).fill("/api/search?area=pasadena&page=3&list=1"));
    expect(readTrail("2-24")).toMatchObject({ missing: null, next: "3-1", position: 48, total: 53 });
    expect(readTrail("3-1")).toMatchObject({ missing: null, next: "3-2", previous: "2-24" });
    expect(readTrail("2-1")).toMatchObject({ missing: 1, previous: null });
    await extendTrail(href, 1);
    expect(readTrail("2-1")).toMatchObject({ missing: null, position: 25, previous: "1-24" });
    expect(readTrail("1-1")).toMatchObject({ missing: null, position: 1, previous: null });
  });

  it("shows nobody the list of somebody else who used this tab, and says for whom it reads on", async () => {
    vi.stubGlobal("location", { origin: "https://liber.test", reload: () => {} });
    let by: string | undefined;
    vi.stubGlobal("fetch", async (_: URL, { headers }: { headers: Record<string, string> }) => { by = headers["x-liber-person"]; return { ok: false, status: 409 }; });
    enter("A");
    rememberTrail({ href: "/saved", ids: ["maya", "omar"], label: "Saved", request: "/api/search?list=1", total: 60 });
    expect(readTrail("maya")).toMatchObject({ missing: 2, next: "omar" });
    // Somebody else has logged in in another tab: this one only learns that there is nothing for it.
    expect([await extendTrail("/saved", 2), by]).toEqual([false, "A"]);
    enter("B");
    expect(readTrail("maya")).toBeNull();
  });

  it("does without a list, a damaged one and a browser that keeps nothing", () => {
    expect(readTrail("a")).toBeNull();
    for (const damaged of ["{", "null", "{\"ids\":[\"a\"]}"]) {
      sessionStorage.setItem("liber-trail", damaged);
      expect(readTrail("a")).toBeNull();
    }
    vi.stubGlobal("sessionStorage", { getItem: () => { throw new Error("Denied."); }, setItem: () => { throw new Error("Denied."); } });
    expect(() => { rememberTrail({ href: "/", ids: ["a"], label: "Map" }); followTrail("/"); }).not.toThrow();
    expect(readTrail("a")).toBeNull();
  });
});
