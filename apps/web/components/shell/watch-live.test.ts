import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentLive, liveConnected, onLiveHint, type Live, type NotificationItem } from "../../lib/live";

const other = vi.hoisted(() => ({ connectRealtime: vi.fn(), listener: undefined as ((person: string) => void) | undefined }));
vi.mock("../../lib/realtime", () => ({ connectRealtime: other.connectRealtime }));
vi.mock("../../lib/whose-tab", () => ({
  onOtherTab: (listener: (person: string) => void) => { other.listener = listener; return () => { other.listener = undefined; }; }, PERSON_HEADER: "x-liber-person",
}));
import { clockNow, setClock } from "../ui/time";
import { watchLive } from "./watch-live";

type Connection = Parameters<typeof import("../../lib/realtime").connectRealtime>[0];
const START = Date.parse("2026-12-24T10:00:00Z");
const counts = (change: Partial<Live> = {}): Live => ({
  adminWork: 0, at: Date.now(), newestChat: null, recent: [], unreadConversations: 0, unreadNotifications: 0, waitingBuyers: 0, waitingInvites: 0, ...change,
});
const notice = (id: string): NotificationItem => ({ actionLabel: "Open", body: "", createdAt: new Date(Date.now()).toISOString(), href: "/saved", id, read: false, title: id, type: "X" });

let answer: () => Response | Promise<Response>;
let page: EventTarget & { hasFocus: () => boolean; visibilityState: string };
let view: EventTarget;
const asked = vi.fn();
const hangUp = vi.fn();
const told = { onBack: vi.fn(), onEnd: vi.fn(), onNews: vi.fn() };
const connection = () => other.connectRealtime.mock.lastCall![0] as Connection;
const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1_000);
let live: ReturnType<typeof watchLive>;
let hints: string[];
let stopHearing: () => void;

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  // Every wait of the polling is the shortest one.
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.clearAllMocks();
  other.connectRealtime.mockReturnValue(hangUp);
  page = Object.assign(new EventTarget(), { hasFocus: () => true, visibilityState: "visible" });
  view = Object.assign(new EventTarget(), { setTimeout: (run: () => void, after: number) => setTimeout(run, after) });
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", view);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("location", { pathname: "/saved" });
  answer = () => Response.json(counts());
  vi.stubGlobal("fetch", async (address: string, init: RequestInit) => { asked(address, init); return answer(); });
  hints = [];
  stopHearing = onLiveHint(({ kind }) => hints.push(kind));
  live = watchLive({ ...told, userId: "maya" });
});
afterEach(() => {
  live.stop();
  stopHearing();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the counts of the frame", () => {
  it("are asked for every ten seconds, and with the live connection once a minute and whenever it tells something", async () => {
    await pass(10);
    expect(asked).toHaveBeenCalledOnce();
    expect(asked).toHaveBeenCalledWith("/api/notifications", expect.objectContaining({ headers: { "x-liber-person": "maya" } }));

    connection().onStatus("connected");
    await pass(1);
    expect([asked.mock.calls.length, liveConnected(), hints]).toEqual([2, true, ["connected"]]);
    await pass(58);
    expect(asked).toHaveBeenCalledTimes(2);
    connection().onHint({ conversationId: "c1", kind: "message" });
    await pass(0);
    expect([asked.mock.calls.length, hints]).toEqual([3, ["connected", "message"]]);

    // From now on one has to ask, and whoever else asks hears of it, too.
    connection().onStatus("lost");
    await pass(10);
    expect([asked.mock.calls.length, liveConnected(), hints.at(-1)]).toEqual([4, false, "lost"]);
  });

  it("say what is new since the first ones, and an older answer never takes the place of a newer one", async () => {
    live.receive(counts({ at: START, unreadConversations: 1 }));
    expect(told.onNews).not.toHaveBeenCalled();
    live.receive(counts({ at: START + 2_000, unreadConversations: 2 }));
    live.receive(counts({ at: START + 1_000, unreadConversations: 1 }));
    expect(told.onNews).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ unreadConversations: 1 }), expect.objectContaining({ unreadConversations: 2 }));
    expect(currentLive().unreadConversations).toBe(2);
  });

  it("bring the right time along, for a device whose clock was set wrong", async () => {
    const HOURS = 3 * 3_600_000;
    live.receive(counts({ at: START - HOURS }));
    expect(clockNow()).toBe(START - HOURS);
    // A slow answer is no wrong clock.
    live.receive(counts({ at: START - 30_000 }));
    expect(clockNow()).toBe(START);
    setClock(Date.now());
  });

  it("tell the open page when something is new that nobody announced", async () => {
    live.receive(counts());
    await pass(1);
    connection().onStatus("connected");
    await pass(1);
    answer = () => Response.json(counts({ recent: [notice("silent")], unreadNotifications: 1 }));
    await pass(60);
    expect(hints).toEqual(["connected", "missed"]);
    answer = () => Response.json(counts({ recent: [notice("loud"), notice("silent")], unreadNotifications: 2 }));
    connection().onHint({ kind: "notification" });
    await pass(1);
    expect(hints).toEqual(["connected", "missed", "notification"]);
  });

  it("are read once when somebody comes back to the window, and not behind another one without the live connection", async () => {
    page.visibilityState = "hidden";
    await pass(60);
    expect(asked).not.toHaveBeenCalled();
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    view.dispatchEvent(new Event("focus"));
    await pass(1);
    expect(asked).toHaveBeenCalledOnce();
  });
});

describe("the live connection of the frame", () => {
  it("begins with what happened since the counts were read", async () => {
    live.receive(counts({ at: START - 5_000 }));
    await pass(1);
    expect(connection()).toMatchObject({ since: START - 15_000, userId: "maya" });
  });

  it("is tried again when it could not even begin", async () => {
    await pass(1);
    connection().onStatus("lost");
    await pass(59);
    expect(other.connectRealtime).toHaveBeenCalledOnce();
    await pass(1);
    expect([other.connectRealtime.mock.calls.length, hangUp.mock.calls.length]).toEqual([2, 1]);
    connection().onStatus("connected");
    connection().onStatus("lost");
    await pass(120);
    expect(other.connectRealtime).toHaveBeenCalledTimes(2);
  });
});

describe("a session that has ended", () => {
  const end = async (status: number) => {
    live.receive(counts({ unreadConversations: 3 }));
    await pass(1);
    answer = () => new Response("{}", { status });
    view.dispatchEvent(new Event("focus"));
    await pass(1);
  };

  it("is said once and leaves nothing on the screen; nothing is asked until somebody comes back to the window", async () => {
    await end(401);
    expect(told.onEnd).toHaveBeenCalledExactlyOnceWith("logged-out");
    expect([currentLive().unreadConversations, hangUp.mock.calls.length]).toEqual([0, 1]);
    asked.mockClear();
    await pass(3_600);
    expect(asked).not.toHaveBeenCalled();

    view.dispatchEvent(new Event("focus"));
    await pass(1);
    expect([asked.mock.calls.length, told.onBack.mock.calls.length, told.onEnd.mock.calls.length]).toEqual([1, 0, 1]);
    // They have logged in again in another tab.
    answer = () => Response.json(counts());
    other.listener!("maya");
    await pass(1);
    expect([told.onBack.mock.calls.length, told.onEnd.mock.calls.length]).toEqual([1, 1]);
  });

  it("is told from somebody else who is logged in now", async () => {
    await end(409);
    expect(told.onEnd).toHaveBeenCalledExactlyOnceWith("somebody-else");
  });

  it("is noticed as soon as another tab belongs to somebody else, and a tab of the same person asks nothing", async () => {
    other.listener!("maya");
    await pass(1);
    expect(asked).not.toHaveBeenCalled();
    for (const [person, status] of [["", 401], ["john", 409]] as const) {
      answer = () => new Response("{}", { status });
      other.listener!(person);
      await pass(1);
    }
    expect(told.onEnd.mock.calls).toEqual([["logged-out"], ["somebody-else"]]);
  });

  it("asks nothing and says nothing after the page has gone", async () => {
    await pass(1);
    live.stop();
    view.dispatchEvent(new Event("focus"));
    live.receive(counts({ unreadConversations: 1 }));
    await pass(600);
    expect([asked.mock.calls.length, currentLive().unreadConversations, liveConnected(), other.listener]).toEqual([0, 0, false, undefined]);
  });
});
