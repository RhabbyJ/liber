import { createElement, useEffect, useImperativeHandle, type Ref } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useChatScroll } from "./use-chat-scroll";

// Just enough of a page for React to run effects in the order of a browser.
class Nothing { disconnect() {} observe() {} }
const document = Object.assign(new EventTarget(), { body: null, hasFocus: () => true, nodeType: 9, querySelector: () => null, visibilityState: "visible" });
const node = () => Object.assign(new EventTarget(), { nodeName: "DIV", nodeType: 1, ownerDocument: document, tagName: "DIV", textContent: "" });
vi.stubGlobal("document", document);
vi.stubGlobal("window", Object.assign(new EventTarget(), { HTMLIFrameElement: Nothing, document, matchMedia: () => ({ matches: true }) }));
vi.stubGlobal("MutationObserver", Nothing);
vi.stubGlobal("ResizeObserver", Nothing);
vi.stubGlobal("cancelAnimationFrame", () => {});

/** Where the reader is, each time an effect hears of it, from the moment a long chat opens. The found line is far above its end. */
async function placesOf(hasFound: boolean) {
  const line = { getAttribute: () => "1", getBoundingClientRect: () => ({ bottom: -8_360 - view.scrollTop, height: 40, top: -8_400 - view.scrollTop }) };
  const view = Object.assign(node(), {
    clientHeight: 600, getBoundingClientRect: () => ({ bottom: 600, height: 600, top: 0 }), querySelector: (what: string) => (hasFound && what === "[data-found]" ? line : null),
    querySelectorAll: () => [line], scrollHeight: 9_000, scrollTop: 0,
  });
  const places: unknown[] = [];
  function Box({ ref }: { ref: Ref<HTMLDivElement> }) {
    useImperativeHandle(ref, () => view as unknown as HTMLDivElement);
    return null;
  }
  function Chat() {
    const { box, place } = useChatScroll({ end: 300, goesOn: false, last: "300", onSeen: () => {} });
    useEffect(() => { places.push(place); }, [place]);
    return createElement(Box, { ref: box });
  }
  const root = createRoot(node() as unknown as Element);
  root.render(createElement(Chat));
  await vi.waitFor(() => expect(places.at(-1)).toBeTruthy());
  root.unmount();
  return places.filter(Boolean);
}

it("a chat that opens at a found line has never been at its end, where the oldest lines are let go", async () => {
  expect(await placesOf(true)).toEqual(["far"]);
  expect(await placesOf(false)).toEqual(["end"]);
});
