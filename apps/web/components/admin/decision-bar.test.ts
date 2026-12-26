import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DecidingProvider } from "./deciding";
import { DecisionBar } from "./decision-bar";

it("takes no press before its scripts are there, or the browser would send the form by itself", () => {
  const bar = createElement(DecisionBar, { looked: true, note: "Words" }, createElement("button", null, "Approve"));
  const props = { children: bar };
  expect(renderToStaticMarkup(createElement(DecidingProvider, props))).toMatch(/ inert=""[^>]*><button>Approve/);
});
