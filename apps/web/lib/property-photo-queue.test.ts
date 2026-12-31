import { afterEach, describe, expect, it, vi } from "vitest";
import { UploadError, type SavedPhoto } from "./direct-upload";
import { createPhotoQueue } from "./property-photo-queue";

const photo = (id: string, order: number): SavedPhoto => ({ caption: null, height: 10, id, order, placeholder: null, width: 10, widths: [320] });
const files = (...names: string[]) => names.map((name) => ({ file: new File(["x"], name), id: crypto.randomUUID() }));
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

/** A server that answers when the test says so. */
function scene(refuse: Record<string, UploadError[]> = {}, offline = false) {
  const open = new Map<string, () => void>();
  /** Says how far one is. */
  const far = new Map<string, (part: number) => void>();
  const arrived: string[] = [];
  const onIdle = vi.fn();
  let most = 0;
  const tries: string[] = [];
  const queue = createPhotoQueue({
    offline: () => offline, onArrived: ({ id, order }) => { arrived.push(`${id}:${order}`); }, onIdle,
    prepare: async (file) => { if (file.name === "odd.heic") throw new UploadError("Can't be opened."); return { file, preview: null }; },
    send: ({ name, onProgress, order, signal }) => () => new Promise((resolve, reject) => {
      tries.push(name);
      far.set(name, onProgress);
      open.set(name, () => {
        open.delete(name);
        const error = refuse[name]?.shift();
        if (error) reject(error);
        else resolve(photo(name, order));
      });
      signal.addEventListener("abort", () => { open.delete(name); reject(new UploadError("Cancelled.")); });
      most = Math.max(most, open.size);
    }),
  });
  const answer = async (...names: string[]) => { for (const name of names) open.get(name)!(); await settled(); };
  const states = () => Object.fromEntries(queue.snapshot().items.map(({ name, state }) => [name, state]));
  const idsOf = (...names: string[]) => queue.snapshot().items.filter(({ name }) => names.includes(name)).map(({ id }) => id);
  return { answer, arrived, far, idsOf, most: () => most, onIdle, open, queue, states, tries };
}

describe("photos on their way", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("travel three at a time and arrive in any order with their own places", async () => {
    const { answer, arrived, most, onIdle, queue, states } = scene();
    queue.add(files("a", "b", "c", "d", "e"), 7);
    await settled();
    expect(states()).toEqual({ a: "sending", b: "sending", c: "sending", d: "waiting", e: "waiting" });
    await answer("c", "a");
    expect(states()).toEqual({ b: "sending", d: "sending", e: "sending" });
    expect(onIdle).not.toHaveBeenCalled();
    await answer("b", "d", "e");
    expect([arrived.sort(), most(), onIdle.mock.calls.length]).toEqual([["a:7", "b:8", "c:9", "d:10", "e:11"], 3, 1]);
  });

  it("say how far they are without a change of the list, so only their own tile is drawn again", async () => {
    const { answer, far, idsOf, queue } = scene({ a: [new UploadError("Try again.", { again: true })] });
    queue.add(files("a", "b"), 0);
    await settled();
    const [[a, b], before, listener] = [idsOf("a", "b"), queue.snapshot(), vi.fn()];
    queue.subscribe(listener);
    far.get("a")!(0.4);
    expect([queue.part(a!), queue.part(b!), listener.mock.calls.length]).toEqual([0.4, 0, 1]);
    expect(queue.snapshot()).toBe(before);
    // The second try begins at the beginning.
    await answer("a");
    queue.retry();
    expect(queue.part(a!)).toBe(0);
  });

  it("do not wait for a bad one, and it says itself what is wrong", async () => {
    const { answer, arrived, idsOf, onIdle, queue } = scene({ b: [new UploadError("The connection was lost. Try again.", { again: true, code: "CONNECTION" })] });
    queue.add(files("odd.heic", "a", "b"), 0);
    await settled();
    await answer("a", "b");
    expect(queue.snapshot().items.map(({ error, name }) => [name, error?.message, error?.again])).toEqual([["odd.heic", "Can't be opened.", false], ["b", "The connection was lost. Try again.", true]]);
    expect(onIdle).toHaveBeenCalledTimes(1);
    queue.retry();
    await settled();
    await answer("b");
    expect([arrived, queue.snapshot().items.map(({ name }) => name)]).toEqual([["a:1", "b:2"], ["odd.heic"]]);
    // It was never there, so the page has nothing to read again.
    queue.drop(idsOf("odd.heic"));
    expect([queue.snapshot().items, onIdle.mock.calls.length]).toEqual([[], 2]);
  });

  it("all wait when the reason concerns them all, and go on together", async () => {
    const limited = () => new UploadError("Try again in 5 minutes.", { again: true, code: "RATE_LIMITED" });
    const { answer, arrived, queue, states, tries } = scene({ a: [limited()] });
    queue.add(files("a", "b", "c", "d", "e"), 0);
    await settled();
    await answer("a");
    expect(queue.snapshot().paused).toEqual({ code: "RATE_LIMITED", message: "Try again in 5 minutes." });
    await answer("b", "c");
    expect(states()).toEqual({ a: "waiting", d: "waiting", e: "waiting" });
    expect(tries).toEqual(["a", "b", "c"]);
    queue.resume();
    await settled();
    await answer("a", "d", "e");
    expect([arrived.length, queue.snapshot()]).toEqual([5, { items: [], paused: null }]);
  });

  it("hold up nothing any more once the last one that waited is taken out", async () => {
    const { answer, arrived, idsOf, onIdle, queue, states } = scene({ a: [new UploadError("Try again in 5 minutes.", { again: true, code: "RATE_LIMITED" })] });
    queue.add(files("a", "b"), 0);
    await settled();
    await answer("a", "b");
    expect([states(), queue.snapshot().paused?.code]).toEqual([{ a: "waiting" }, "RATE_LIMITED"]);
    queue.drop(idsOf("a"));
    expect([queue.snapshot(), onIdle.mock.calls.length]).toEqual([{ items: [], paused: null }, 1]);
    queue.add(files("c"), 2);
    await settled();
    await answer("c");
    expect(arrived).toEqual(["b:1", "c:2"]);
  });

  it.each([["SIGNED_OUT", 0], ["OTHER_PERSON", 0], ["UNAVAILABLE", 1]] as const)("taken out during %s, have the page read again %i times", async (code, times) => {
    const { answer, idsOf, onIdle, queue } = scene({ a: [new UploadError("Not now.", { again: true, code })] });
    queue.add(files("a"), 0);
    await settled();
    await answer("a");
    queue.drop(idsOf("a"));
    expect([queue.snapshot(), onIdle.mock.calls.length]).toEqual([{ items: [], paused: null }, times]);
    queue.stop();
  });

  it("wait while there is no connection at all, and go on when it is back", async () => {
    const lost = () => new UploadError("You're offline.", { again: true, code: "CONNECTION" });
    const { answer, queue, states } = scene({ a: [lost()] }, true);
    queue.add(files("a"), 0);
    await settled();
    await answer("a");
    expect([states(), queue.snapshot().paused?.message]).toEqual([{ a: "waiting" }, "You're offline."]);
    queue.wake();
    await settled();
    expect([states(), queue.snapshot().paused]).toEqual([{ a: "sending" }, null]);
  });

  it("go on by themselves after a lost connection, but not after a limit or when the file is no good", async () => {
    const { answer, queue, states } = scene({
      a: [new UploadError("The connection was lost.", { again: true, code: "CONNECTION" })], b: [new UploadError("Try again in 5 minutes.", { again: true, code: "RATE_LIMITED" })],
    });
    queue.add(files("odd.heic", "a"), 0);
    await settled();
    await answer("a");
    expect(states()).toEqual({ a: "failed", "odd.heic": "failed" });
    queue.wake();
    await settled();
    expect(states()).toEqual({ a: "sending", "odd.heic": "failed" });
    await answer("a");
    queue.add(files("b"), 2);
    await settled();
    await answer("b");
    queue.wake();
    expect([states(), queue.snapshot().paused?.code]).toEqual([{ b: "waiting", "odd.heic": "failed" }, "RATE_LIMITED"]);
  });

  it("go on by themselves after an outage, each of them once", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const outage = () => new UploadError("LiberDoor can't be reached right now. Try again in a minute.", { again: true, code: "UNAVAILABLE" });
    const { answer, queue, states, tries } = scene({ a: [outage()], b: [outage()] });
    queue.add(files("a", "b", "c", "d"), 0);
    await settled();
    await answer("a", "b");
    expect([states(), queue.snapshot().paused?.message]).toEqual([{ a: "waiting", b: "waiting", c: "sending", d: "waiting" }, "LiberDoor can't be reached right now. It goes on by itself."]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect([states(), queue.snapshot().paused, tries.join("")]).toEqual([{ a: "sending", b: "sending", c: "sending", d: "waiting" }, null, "abcab"]);
    await answer("a", "b", "c");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(tries.join("")).toBe("abcabd");
  });

  it("stop at once when they are taken out or the page is left", async () => {
    const { arrived, idsOf, onIdle, open, queue } = scene();
    queue.add(files("a", "b"), 0);
    await settled();
    queue.drop(idsOf("a"));
    await settled();
    expect([[...open.keys()], queue.snapshot().items.map(({ name }) => name)]).toEqual([["b"], ["b"]]);
    queue.stop();
    await settled();
    expect([open.size, arrived, queue.snapshot().items, onIdle.mock.calls.length]).toEqual([0, [], [], 0]);
  });
});
