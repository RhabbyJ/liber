import { afterEach, beforeEach, expect, it, vi } from "vitest";

const place = { pathname: "/messages/1" };
let typedHere: () => boolean;

beforeEach(async () => {
  vi.resetModules();
  place.pathname = "/messages/1";
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("location", place);
  ({ typedHere } = await import("./typed"));
});
afterEach(() => { vi.unstubAllGlobals(); });

/** Somebody types into a box of the page. */
function type(value: string, more = {}) {
  const box = { form: null, isConnected: true, type: "textarea", value, ...more };
  window.dispatchEvent(Object.defineProperty(new Event("input"), "target", { value: box }));
  return box;
}

it("knows what still stands in a box, and forgets what was sent, deleted or closed", () => {
  expect(typedHere()).toBe(false);
  const message = type("See you at three.");
  expect(typedHere()).toBe(true);
  message.value = "";
  expect(typedHere()).toBe(false);
  const note = type("Is there parking?");
  expect(typedHere()).toBe(true);
  note.isConnected = false;
  expect(typedHere()).toBe(false);
});

it("does not count what has done its work already: a choice outside of a form, and a search", () => {
  for (const kind of ["checkbox", "radio", "range", "search", "select-one"]) type("Unread", { type: kind });
  expect(typedHere()).toBe(false);
  // Nobody has sent this one yet.
  type("YES", { form: {}, type: "radio" });
  expect(typedHere()).toBe(true);
});

it("is about the page that is open", () => {
  const box = type("Half a sentence");
  place.pathname = "/messages/2";
  expect(typedHere()).toBe(false);
  place.pathname = "/messages/1";
  expect(typedHere()).toBe(true);
  place.pathname = "/tours";
  const other = type("x");
  other.value = "";
  expect([box.value, typedHere()]).toEqual(["Half a sentence", false]);
});
