import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentLive, onRefreshLive, publishLive } from "./live";
import { markAllNotificationsRead, markNotificationRead, markPagesRead } from "./notification-client";

const refresh = vi.fn();
function answer(response: () => Promise<Response>) {
  const fetch = vi.fn(response);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("notification read receipts", () => {
  beforeEach(() => {
    refresh.mockReset();
    onRefreshLive(refresh);
    publishLive({
      adminWork: 0,
      at: 0,
      newestChat: null,
      recent: [{ actionLabel: "Open", body: "", createdAt: "2026-12-24T10:00:00Z", href: "/messages", id: "n1", read: false, title: "T", type: "message" }],
      unreadConversations: 1,
      unreadNotifications: 3,
      waitingBuyers: 0,
      waitingInvites: 0,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    onRefreshLive(null);
    publishLive(null);
  });

  it("shows the read state at once, then tells the server with a request that outlives the page", async () => {
    const fetch = answer(async () => new Response("{}"));
    const sent = markNotificationRead("n1");
    expect(currentLive()).toMatchObject({ recent: [{ id: "n1", read: true }], unreadConversations: 1, unreadNotifications: 2 });
    expect(await sent).toBe(true);
    expect(fetch).toHaveBeenCalledWith("/api/notifications", expect.objectContaining({
      body: JSON.stringify({ notificationId: "n1" }), credentials: "same-origin", keepalive: true, method: "PATCH",
    }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("never counts the same notification down twice, or one that is not shown", async () => {
    answer(async () => new Response("{}"));
    await markNotificationRead("n1");
    await markNotificationRead("n1");
    await markNotificationRead("older");
    expect(currentLive().unreadNotifications).toBe(2);
  });

  it("marks everything read and reads the counts again", async () => {
    const fetch = answer(async () => new Response("{}"));
    expect(await markAllNotificationsRead()).toBe(true);
    expect(fetch).toHaveBeenCalledWith("/api/notifications", expect.objectContaining({ body: JSON.stringify({ all: true }) }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("tells the server which pages somebody looks at, when that can be what a notification is about", () => {
    const looked = (...pages: string[]) => {
      const fetch = answer(async () => new Response("{}"));
      markPagesRead(pages);
      return (fetch.mock.calls as unknown as [string, { body: string }][]).map(([, { body }]) => (JSON.parse(body) as { hrefs: string[] }).hrefs);
    };
    const [known] = currentLive().recent;
    // Two more are unread that the frame does not know: they can lead anywhere, only not to every view of the map.
    expect([looked("/messages"), looked("/saved", "/saved?home=1"), looked("/", "/?beds=3")]).toEqual([[["/messages"]], [["/saved", "/saved?home=1"]], []]);
    // All of them are known now, one with a place on its page.
    publishLive({ ...currentLive(), recent: [{ ...known!, href: "/?home=1" }, { ...known!, href: "/buyer/badges#funds" }], unreadNotifications: 2 });
    expect([looked("/", "/?home=1"), looked("/", "/?home=2"), looked("/buyer/badges"), looked("/saved")]).toEqual([[["/?home=1"]], [], [["/buyer/badges"]], []]);
  });

  it("reports a refusal and a lost connection", async () => {
    answer(async () => new Response("{}", { status: 403 }));
    expect(await markNotificationRead("n1")).toBe(false);
    answer(async () => { throw new Error("offline"); });
    expect(await markNotificationRead("n1")).toBe(false);
  });
});
