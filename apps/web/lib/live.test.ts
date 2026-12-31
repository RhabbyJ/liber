import { afterEach, describe, expect, it, vi } from "vitest";
import { arrivals, currentLive, hasNews, parseLive, publishLive, refreshLive, onRefreshLive, onLiveHint, sendLiveHint, type Live, type NotificationItem } from "./live";

const item = (id: string, createdAt: string, read = false): NotificationItem => ({
  actionLabel: "Open", body: "Body", createdAt, href: "/messages", id, read, title: "Title", type: "message",
});
const none: Live = { adminWork: 0, at: 0, newestChat: null, recent: [], unreadConversations: 0, unreadNotifications: 0, waitingBuyers: 0, waitingInvites: 0 };
const live = (recent: NotificationItem[], unreadNotifications = recent.length): Live => ({ ...none, recent, unreadNotifications });

afterEach(() => publishLive(null));

describe("live counts", () => {
  it("only uses an answer with every part in the expected shape", () => {
    const good = { ...live([item("a", "2026-12-24T10:00:00Z")]), at: 1_800_000_000_000, newestChat: { id: "c1", name: "Hope" } };
    expect(parseLive(good)).toEqual(good);
    expect(parseLive({ ...good, newestChat: null })).toEqual({ ...good, newestChat: null });
    for (const bad of [
      null, "x", {}, { ...good, unreadNotifications: -1 }, { ...good, unreadConversations: "2" }, { ...good, adminWork: undefined }, { ...good, waitingBuyers: 1.5 }, { ...good, waitingInvites: null }, { ...good, recent: "none" },
      { ...good, at: undefined }, { ...good, newestChat: undefined }, { ...good, newestChat: { id: "c1" } },
      live([{ ...item("a", "2026-12-24T10:00:00Z"), href: "https://evil.example" }]),
      live([{ ...item("a", "2026-12-24T10:00:00Z"), href: "//evil.example" }]),
      live([{ ...item("a", "2026-12-24T10:00:00Z"), href: "/\t/evil.example" }]),
      live([item("a", "yesterday")]),
    ]) expect(parseLive(bad)).toBeNull();
  });

  it("announces only unread things that were not there before", () => {
    const before = live([item("b", "2026-12-24T10:00:00Z"), item("a", "2026-12-24T09:00:00Z")]);
    const after = live([
      item("d", "2026-12-24T10:05:00Z"), item("c", "2026-12-24T10:04:00Z", true), item("b", "2026-12-24T10:00:00Z"),
      // An older one that moves up because something above it was removed is no news.
      item("z", "2026-12-23T10:00:00Z"),
    ]);
    expect(arrivals(before, after).map(({ id }) => id)).toEqual(["d"]);
  });

  it("tells news from what was only read somewhere else", () => {
    const before = { ...live([item("a", "2026-12-24T09:00:00Z")]), adminWork: 2, unreadConversations: 1, waitingInvites: 1 };
    for (const news of [{ unreadConversations: 2 }, { adminWork: 3 }, { waitingBuyers: 1 }, { waitingInvites: 2 }, { recent: [item("b", "2026-12-24T10:00:00Z"), ...before.recent] }]) {
      expect(hasNews(before, { ...before, ...news })).toBe(true);
    }
    for (const none of [{}, { unreadConversations: 0 }, { adminWork: 1 }, { waitingInvites: 0 }, { recent: [item("a", "2026-12-24T09:00:00Z", true)], unreadNotifications: 0 }]) {
      expect(hasNews(before, { ...before, ...none })).toBe(false);
    }
  });

  it("passes refreshes and hints on to whoever is listening, and stops when they leave", () => {
    const refresh = vi.fn();
    const hint = vi.fn();
    onRefreshLive(refresh);
    const stop = onLiveHint(hint);
    refreshLive();
    sendLiveHint({ conversationId: "c1", kind: "message" });
    onRefreshLive(null);
    stop();
    refreshLive();
    sendLiveHint({ kind: "message" });
    expect(refresh).toHaveBeenCalledOnce();
    expect(hint).toHaveBeenCalledExactlyOnceWith({ conversationId: "c1", kind: "message" });
    expect(currentLive()).toEqual(none);
  });
});
