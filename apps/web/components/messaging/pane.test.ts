import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { A } from "./browser.test-helper";
import type { Brought } from "./chat";
import { Pane } from "./pane";

vi.mock("next/navigation", () => ({ usePathname: () => `/messages/${A}` }));

/** What a page shows of its chat before the browser asks for anything itself. */
async function shown(first: Promise<Brought>) {
  const errors: unknown[] = [];
  const page = await renderToReadableStream(createElement(Pane, { first, firstId: A }), { onError: (error) => { errors.push(error); } });
  return { errors, html: await new Response(page).text() };
}

it("says so when the page has found no such chat", async () => {
  expect((await shown(Promise.resolve(null))).html).toContain("It may belong to another account.");
});

it("keeps the details beside the chat in browsers without :has()", () => {
  const css = readFileSync(new URL("./pane.module.css", import.meta.url), "utf8");
  expect(css).not.toContain(":has(");
  expect(css.match(/\.pane\[data-chat\] \{\s+grid-template-columns/g)).toHaveLength(2);
});

it("goes on loading when the page broke off on its way, and does not count that as a fault of the site", async () => {
  const { errors, html } = await shown(Promise.reject(new Error("Connection closed.")));
  expect(errors).toEqual([]);
  expect(html).toContain("Loading messages");
});
