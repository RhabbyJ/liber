import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { currentLive, publishLive } from "../../lib/live";
import { NewsRefresh } from "./news-refresh";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("../ui/overlay", () => ({ useRefreshBelow: () => refresh }));

// Just enough of a page for React to run effects.
const document = Object.assign(new EventTarget(), { body: null, nodeType: 9, visibilityState: "visible" });
const node = () => Object.assign(new EventTarget(), { nodeName: "DIV", nodeType: 1, ownerDocument: document, tagName: "DIV", textContent: "" });
vi.stubGlobal("document", document);
vi.stubGlobal("window", Object.assign(new EventTarget(), { HTMLIFrameElement: class {}, document }));

const at = (minute: number) => `2026-12-24T10:${String(minute).padStart(2, "0")}:00.000Z`;
const arrives = (minute: number) => publishLive({
  ...currentLive(), recent: [{ actionLabel: "", body: "", createdAt: at(minute), href: "/", id: `at ${minute}`, read: false, title: "", type: "SEARCH_ALERT" }, ...currentLive().recent],
});
const looks = (state: "hidden" | "visible") => {
  document.visibilityState = state;
  document.dispatchEvent(new Event("visibilitychange"));
};
/** Long enough for React to run effects that nobody waits for. */
const soon = () => new Promise((done) => setTimeout(done, 20));

let root: ReturnType<typeof createRoot>;
async function readAt(minute: number) {
  root.render(createElement(NewsRefresh, { asOf: at(minute) }));
  await soon();
}
beforeEach(() => {
  refresh.mockClear();
  publishLive(null);
  document.visibilityState = "visible";
  root = createRoot(node() as unknown as Element);
});
afterEach(() => root.unmount());

it("reads a page again once for everything that is newer than it", async () => {
  arrives(1);
  await readAt(2);
  expect(refresh).toHaveBeenCalledTimes(0);
  arrives(3);
  await soon();
  expect(refresh).toHaveBeenCalledTimes(1);
  await readAt(4);
  arrives(5);
  await soon();
  expect(refresh).toHaveBeenCalledTimes(2);
});

it("does not ask forever when the clock of the site is behind the one of the database", async () => {
  await readAt(2);
  arrives(9);
  await soon();
  for (const minute of [3, 4]) await readAt(minute);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("waits until somebody looks: reading the map counts as having seen the buyers in it", async () => {
  await readAt(2);
  looks("hidden");
  arrives(3);
  await soon();
  expect(refresh).toHaveBeenCalledTimes(0);
  looks("visible");
  looks("visible");
  expect(refresh).toHaveBeenCalledTimes(1);
});
