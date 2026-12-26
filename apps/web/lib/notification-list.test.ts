import { describe, expect, it } from "vitest";
import type { NotificationItem } from "./live";
import { byDay, upToDate, withOlder } from "./notification-list";

const item = (id: string, minute: number, read = false): NotificationItem => ({
  actionLabel: "Open", body: "", createdAt: `2026-12-24T10:${String(minute).padStart(2, "0")}:00.000Z`, href: "/", id, read, title: id, type: "INVITE_RECEIVED",
});
const looks = (items: NotificationItem[]) => items.map(({ id, read }) => (read ? id : `${id}*`)).join(" ");
/** A page with more behind it, and the last one. */
const some = (...items: NotificationItem[]) => ({ items, next: "more" });
const all = (...items: NotificationItem[]) => ({ items, next: null });

it("puts older ones at the end, each once", () => {
  expect(looks(withOlder([item("c", 30), item("b", 20)], all(item("b", 20), item("a", 10))))).toBe("c* b* a*");
});

describe("bringing the list up to date", () => {
  it("puts what just arrived on top, and leaves alone what lies further down", () => {
    expect(looks(upToDate([item("c", 30), item("b", 20)], some(item("d", 40), item("c", 30))))).toBe("d* c* b*");
  });

  it("orders two of the same moment as the database does", () => {
    expect(looks(upToDate([item("a", 10)], all(item("b", 10), item("a", 10))))).toBe("b* a*");
  });

  it("shows as read what was read on another device, and never the other way round", () => {
    expect(looks(upToDate([item("b", 20), item("a", 10)], all(item("b", 20, true), item("a", 10))))).toBe("b a*");
    expect(looks(upToDate([item("b", 20, true)], all(item("b", 20))))).toBe("b");
  });

  it("knows that everything is read, also further down than the page reaches", () => {
    expect(looks(upToDate([item("b", 20), item("a", 10)], some(item("b", 20, true)), { allRead: true }))).toBe("b a");
  });

  it("takes away what something newer replaced, as far down as the page reaches", () => {
    const shown = [item("c", 30), item("b", 20), item("a", 10)];
    expect(looks(upToDate(shown, some(item("d", 40), item("b", 20))))).toBe("d* b* a*");
    expect(looks(upToDate(shown, all(item("d", 40))))).toBe("d*");
    expect(looks(upToDate(shown, all()))).toBe("");
  });

  it("keeps such a row in Unread, as read: it can have been read somewhere else", () => {
    const shown = [item("c", 30), item("b", 20), item("a", 10)];
    expect(looks(upToDate(shown, some(item("d", 40), item("b", 20)), { unreadOnly: true }))).toBe("d* c b* a*");
    expect(looks(upToDate(shown, all(item("b", 20)), { unreadOnly: true }))).toBe("c b* a");
  });

  it("changes nothing when nothing changed", () => {
    const shown = [item("b", 20), item("a", 10, true)];
    expect(upToDate(shown, all(...shown))).toEqual(shown);
  });
});

it("cuts the list into days as they are in Los Angeles", () => {
  const at = (id: string, createdAt: string) => ({ ...item(id, 0), createdAt });
  const days = byDay([at("c", "2026-12-24T09:00:00.000Z"), at("b", "2026-12-24T07:59:00.000Z"), at("a", "2026-12-23T20:00:00.000Z")]);
  expect(days.map(({ day, told }) => [day, looks(told)])).toEqual([["2026-12-24", "c*"], ["2026-12-23", "b* a*"]]);
});
