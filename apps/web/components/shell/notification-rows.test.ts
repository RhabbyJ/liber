import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("../ui/panel-link", () => ({ PanelLink: ({ children }: { children: object }) => children }));
import { NotificationRows } from "./notification-rows";

it("says whose clock a time under the name of a day is on", () => {
  const items = [{ actionLabel: "Open", body: "", createdAt: "2026-12-24T18:30:00.000Z", href: "/saved", id: "one", read: true, title: "News", type: "X" }];
  const words = (timeOnly: boolean) => renderToStaticMarkup(createElement("ul", null, createElement(NotificationRows, { items, timeOnly }))).replace(/<[^>]*>/g, "").replaceAll("\u00a0", " ");
  expect(words(true)).toContain("10:30 AM PT");
  expect(words(false)).not.toContain("PT");
});
