import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepPlaces } from "./scroll-place";

const HEIGHT = 800;
/** How long the page is, and what tells of it. */
let page: { grown: (() => void) | null; height: number };
let view: EventTarget & { location: { hash: string; href: string; pathname: string }; scrollY: number };
let steps: EventTarget & { currentEntry: { key: string } };
let stop: () => void;

/** The window cannot go further than the page. */
function scroll(top: number) {
  view.scrollY = Math.max(0, Math.min(top, page.height - HEIGHT));
  view.dispatchEvent(new Event("scroll"));
}
function grow(height: number) {
  page.height = height;
  page.grown?.();
}
const tell = (navigationType: "push" | "replace" | "traverse", url = "") => steps.dispatchEvent(Object.assign(new Event("currententrychange"), { from: { url }, navigationType }));
/** To another step: a link opens a page that is this long at once, Back returns to one. */
function go(key: string, navigationType: "push" | "traverse", height: number) {
  steps.currentEntry = { key };
  tell(navigationType);
  page.height = height;
  if (navigationType === "traverse") view.dispatchEvent(new Event("popstate"));
  scroll(navigationType === "push" ? 0 : view.scrollY);
}

beforeEach(() => {
  vi.useFakeTimers();
  page = { grown: null, height: 3_000 };
  steps = Object.assign(new EventTarget(), { currentEntry: { key: "list" } });
  const document = { body: {}, documentElement: { get scrollHeight() { return page.height; } } };
  view = Object.assign(new EventTarget(), {
    document, innerHeight: HEIGHT, location: { hash: "", href: "http://localhost/saved", pathname: "/saved" }, navigation: steps, scrollTo: (_left: number, top: number) => scroll(top), scrollY: 0,
  });
  vi.stubGlobal("window", view);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => run());
  vi.stubGlobal("ResizeObserver", class {
    constructor(private readonly told: () => void) {}
    disconnect() { page.grown = null; }
    observe() { page.grown = this.told; }
  });
  stop = keepPlaces()!;
  scroll(1_500);
  go("one", "push", 1_000);
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("goes on to the place once the page is there, also in two steps", () => {
  go("list", "traverse", 900);
  expect(view.scrollY).toBe(0);
  grow(1_200);
  expect(view.scrollY).toBe(400);
  grow(3_000);
  expect(view.scrollY).toBe(1_500);
  grow(4_000);
  scroll(200);
  grow(5_000);
  expect(view.scrollY).toBe(200);
});

it("remembers the place, not how far a page that was too short let it go", () => {
  go("list", "traverse", 900);
  grow(1_200);
  go("one", "traverse", 1_000);
  go("list", "traverse", 900);
  grow(3_000);
  expect(view.scrollY).toBe(1_500);
});

it("leaves a page alone that was long enough from the start", () => {
  go("list", "traverse", 3_000);
  scroll(700); // the list goes on at the buyer somebody saw last
  grow(3_100);
  expect(view.scrollY).toBe(700);
});

it("goes there as well when the address names a place on the page and the browser went to that", () => {
  view.location.hash = "#fit";
  go("list", "traverse", 3_000);
  scroll(700);
  grow(3_000);
  expect(view.scrollY).toBe(1_500);
});

it("knows where a page began that was opened at a place", () => {
  stop();
  Object.assign(steps, { currentEntry: { key: "opened at a place" } });
  view.location.hash = "#fit";
  page.height = 3_000;
  scroll(900);
  stop = keepPlaces()!;
  go("dialog", "push", 3_000);
  go("opened at a place", "traverse", 3_000);
  scroll(0);
  grow(3_000);
  expect(view.scrollY).toBe(900);
});

it("knows two visits of the same page apart", () => {
  go("list again", "push", 3_000);
  go("two", "push", 1_000);
  go("list again", "traverse", 900);
  grow(3_000);
  expect(view.scrollY).toBe(0);
});

it.each(["keydown", "pointerdown", "touchstart", "wheel"])("gives way after %s", (own) => {
  go("list", "traverse", 900);
  view.dispatchEvent(new Event(own));
  grow(3_000);
  expect(view.scrollY).toBe(0);
});

it("goes on when the page notes something in the history, and not when it leads to another one", () => {
  go("list", "traverse", 900);
  tell("replace");
  grow(3_000);
  expect(view.scrollY).toBe(1_500);
  go("one", "traverse", 1_000);
  go("list", "traverse", 900);
  view.location.pathname = "/";
  tell("replace");
  scroll(0);
  grow(3_000);
  expect(view.scrollY).toBe(0);
});

it("stays where it is when the page is only read again, and goes to the top of another one", async () => {
  page.height = 3_000;
  for (const [before, place] of [["http://localhost/saved", 700], ["http://localhost/saved?view=2", 0]] as const) {
    scroll(700);
    tell("replace", before);
    scroll(0);
    await Promise.resolve();
    expect(view.scrollY).toBe(place);
  }
});

it("does not move a page that is a little longer much later", () => {
  go("list", "traverse", 900);
  vi.advanceTimersByTime(10_000);
  grow(3_000);
  expect(view.scrollY).toBe(0);
});

it("leaves it to the browser where that does not tell its steps", () => {
  Object.assign(view, { navigation: undefined });
  expect(keepPlaces()).toBeUndefined();
});
