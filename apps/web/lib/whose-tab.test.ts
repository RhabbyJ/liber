import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The channel that all tabs of one browser share, without this one hearing itself. */
const channel = { onmessage: null as ((event: { data: unknown }) => void) | null, postMessage: vi.fn() };
const reload = vi.fn();
let tab: typeof import("./whose-tab");

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal("BroadcastChannel", class { constructor() { return channel; } });
  vi.stubGlobal("location", { reload });
  tab = await import("./whose-tab");
});
afterEach(() => vi.unstubAllGlobals());

describe("whose tab this is", () => {
  it("is also known where the browser forbids to store anything, and no tab can hear another", () => {
    vi.stubGlobal("BroadcastChannel", class { constructor() { throw new DOMException("The operation is insecure.", "SecurityError"); } });
    tab.enter("maya");
    expect(tab.currentPerson()).toBe("maya");
    expect(tab.tabChannel("another")).toBeUndefined();
  });

  it("is nobody's at first, and then of whoever the frame was made for", () => {
    expect(tab.currentPerson()).toBe("");
    tab.enter("maya");
    expect(tab.currentPerson()).toBe("maya");
    expect(channel.postMessage).toHaveBeenLastCalledWith("maya");
  });

  it("forgets what was kept about somebody once they are not here any more, and not before", () => {
    const [forget, gone] = [vi.fn(), vi.fn()];
    tab.onPersonChange(forget);
    tab.onPersonChange(gone)();
    tab.enter("maya");
    tab.enter("maya");
    expect(forget).not.toHaveBeenCalled();
    tab.enter("");
    expect([forget.mock.calls.length, gone.mock.calls.length, tab.currentPerson()]).toEqual([1, 0, ""]);
  });

  it("begins anew when another account logs in over a page of the first one, also with a guest's page in between", () => {
    for (const person of ["", "maya", "", "maya"]) tab.enter(person);
    expect(reload).not.toHaveBeenCalled();
    tab.enter("");
    tab.enter("john");
    expect(reload).toHaveBeenCalledOnce();
  });

  it("hears whose the other tabs are", () => {
    const listener = vi.fn();
    const stop = tab.onOtherTab(listener);
    tab.enter("maya");
    channel.onmessage!({ data: "john" });
    channel.onmessage!({ data: { person: "john" } });
    stop();
    channel.onmessage!({ data: "omar" });
    expect(listener).toHaveBeenCalledExactlyOnceWith("john");
  });
});
