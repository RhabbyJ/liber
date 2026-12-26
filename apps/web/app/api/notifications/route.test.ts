import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ activity: vi.fn(), getSessionUser: vi.fn(), mark: vi.fn(), page: vi.fn() }));
vi.mock("@liber/db", () => ({ prisma: {} }));
vi.mock("../../../server/session", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("../../../server/notifications", () => ({ markNotificationsRead: mocks.mark, readActivity: mocks.activity, readNotificationPage: mocks.page }));

import { GET as FEED } from "./feed/route";
import { GET, PATCH } from "./route";

const user = { id: "owner", roles: ["BUYER"] };
const activity = { recent: [], unreadConversations: 2, unreadNotifications: 1 };
const get = (path = "") => new NextRequest(`https://liber.example/api/notifications${path}`, { headers: { host: "liber.example" } });
const patch = (body: unknown, headers: Record<string, string> = {}) => new NextRequest("https://liber.example/api/notifications", {
  body: typeof body === "string" ? body : JSON.stringify(body),
  headers: { "content-type": "application/json", host: "liber.example", origin: "https://liber.example", ...headers },
  method: "PATCH",
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getSessionUser.mockResolvedValue(user);
  mocks.activity.mockResolvedValue(activity);
  mocks.page.mockResolvedValue({ items: [], next: null });
});

describe("the notifications API", () => {
  it("answers the signed-in person only, and marks nothing on reading", async () => {
    const response = await GET(get());
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(activity);
    expect(mocks.activity).toHaveBeenCalledWith(user, undefined);
    expect(mocks.mark).not.toHaveBeenCalled();

    mocks.getSessionUser.mockResolvedValue(null);
    for (const refused of [await GET(get()), await PATCH(patch({ all: true })), await FEED(get("/feed"))]) expect(refused.status).toBe(401);
    expect(mocks.mark).not.toHaveBeenCalled();
    expect(mocks.page).not.toHaveBeenCalled();
  });

  it("does not count the chat somebody is looking at", async () => {
    const chat = "5e9dc082-2b7e-496d-807a-a4a95bacc271";
    await GET(get(`?chat=${chat}`));
    expect(mocks.activity).toHaveBeenLastCalledWith(user, chat);
    expect((await GET(get("?chat=c1"))).status).toBe(400);
  });

  it("marks one or all read for the session's owner", async () => {
    expect((await PATCH(patch({ notificationId: " n1 " }))).ok).toBe(true);
    expect(mocks.mark).toHaveBeenLastCalledWith(user, { notificationId: "n1" });
    await PATCH(patch({ all: true }));
    expect(mocks.mark).toHaveBeenLastCalledWith(user, { all: true });
  });

  it.each([
    { notificationId: "n1", userId: "someone" }, { all: true, userId: "someone" }, { all: true, notificationId: "n1" }, { all: false }, {},
    { notificationId: " " }, { notificationId: "x".repeat(192) }, { notificationId: 2 }, "{",
  ])("refuses %j", async (body) => {
    expect((await PATCH(patch(body))).status).toBe(400);
    expect(mocks.mark).not.toHaveBeenCalled();
  });

  it("refuses writes from other sites before looking at who is signed in", async () => {
    const foreign: Record<string, string>[] = [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }, { origin: "" }];
    for (const headers of foreign) {
      expect((await PATCH(patch({ all: true }, headers))).status).toBe(403);
    }
    expect(mocks.getSessionUser).not.toHaveBeenCalled();
  });

  it("pages through older ones", async () => {
    expect(await (await FEED(get("/feed?show=unread&before=2026-10-07T09:30:00.000Z_n1"))).json()).toEqual({ items: [], next: null });
    expect(mocks.page).toHaveBeenCalledWith(user, { before: "2026-10-07T09:30:00.000Z_n1", unreadOnly: true });
    expect((await FEED(get("/feed?show=everything"))).status).toBe(400);
  });
});
