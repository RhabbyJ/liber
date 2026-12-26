import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// A server knows of no messages and draws none. Here they are drawn as in a browser.
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), useSyncExternalStore: (_: unknown, read: () => unknown) => read() }));
vi.mock("../../lib/online", () => ({ useDisconnected: () => false }));

let messages: typeof import("./toast");
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  messages = await import("./toast");
});
afterEach(() => { vi.useRealTimers(); });

const undo = { label: "Undo", onClick() {} };
/** What stands on the screen, each message with its button. */
const shown = () => [...renderToStaticMarkup(createElement(messages.ToastList)).matchAll(/<span>([^<]*)<\/span>(?:<button type="button">([^<]*))?/g)].map(([, words, button]) => (button ? `${words} [${button}]` : words));

it("keeps the undo of the first when the same happens to something else", () => {
  messages.toast("Photo deleted", undo);
  messages.toast("Photo deleted", undo);
  expect(shown()).toEqual(["Photo deleted [Undo]", "Photo deleted [Undo]"]);
  for (const about of ["one search", "another"]) messages.toast("Search deleted", undo, about);
  expect(shown()).toEqual(["Photo deleted [Undo]", "Search deleted [Undo]", "Search deleted [Undo]"]);
});

it("says once what is only said again", () => {
  for (const about of ["one", "two"]) messages.toast("Saved", undefined, about);
  for (const about of ["one search", "one search"]) messages.toast("Search deleted", undo, about);
  for (const message of ["Load it again.", "Load it again."]) messages.toastRefusal({ code: "OUTDATED", message });
  expect(shown()).toEqual(["Saved", "Search deleted [Undo]", "Load it again. [Load page]"]);
});

it("is read out one by one, and not all of them again with each new one", () => {
  messages.toast("Cora hidden", undo);
  expect(renderToStaticMarkup(createElement(messages.ToastList))).toMatch(/^<div aria-atomic="false" aria-live="polite"/);
});
