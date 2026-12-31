import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Marks } from "../../server/search/marks";
import { enter, other, read, said, savedAt, server, startAnew, tab, wait } from "./marks.test-helper";

vi.mock("../ui/toast", () => ({
  dropToast: (about: string) => { for (const one of said) if (one.about === about) delete one.action; },
  toast: (text: string, action?: (typeof said)[number]["action"], about?: string) => said.push({ about, action, text }), toastRefusal: ({ message }: Error) => said.push({ text: message }),
}));
vi.mock("../../lib/whose-tab", () => ({ currentPerson: () => tab.person, onPersonChange: (listener: () => void) => tab.listeners.push(listener), PERSON_HEADER: "x-liber-person", tabChannel: () => undefined }));

const load = () => import("./marks");
/** What a card or a page shows, when this is what the server had said. */
async function shown(id: string, fromServer: Marks) {
  const { sinceNow, withSince } = await load();
  return withSince(fromServer, sinceNow(id));
}

beforeEach(() => {
  startAnew();
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("a press", () => {
  it("shows at once, wins over every older answer, and gives way to a newer one", async () => {
    const { markBuyer } = await load();
    const old = read("maya");
    markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
    expect(await shown("maya", old)).toMatchObject({ saved: true });
    await wait(200);
    expect(await shown("maya", old)).toMatchObject({ saved: true });
    await wait(3_600_000);
    other("maya", { mark: "NONE", note: "Not in May" });
    expect(await shown("maya", read("maya"))).toMatchObject({ note: "Not in May", saved: false });
    expect(await shown("maya", old)).toMatchObject({ saved: true });
  });

  it("brings along what another device wrote", async () => {
    const { markBuyer } = await load();
    const old = read("maya");
    other("maya", { note: "Budget is 1.4M now" });
    markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
    await wait(200);
    expect(await shown("maya", old)).toMatchObject({ note: "Budget is 1.4M now", saved: true });
  });

  it("does not take back what was written right after it, when its own answer comes last", async () => {
    const { markBuyer, noteBuyer } = await load();
    const [old, quick] = [read("maya"), globalThis.fetch];
    vi.stubGlobal("fetch", async (address: string, init: RequestInit) => {
      const answer = await quick(address, init);
      if (String(init.body).includes("mark")) await new Promise((done) => setTimeout(done, 400));
      return answer;
    });
    markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
    void noteBuyer("maya", "Wants a pool", [""]);
    await wait(1_000);
    expect(await shown("maya", old)).toMatchObject({ note: "Wants a pool", saved: true });
  });

  it("counts in a list that was made before it, and not in a later one: the same person may have gone on with another device", async () => {
    const { isSince, markBuyer, sinceNow } = await load();
    const now = () => new Date().toISOString();
    const early = now();
    const counts = (asOf: string) => isSince(asOf, sinceNow("maya")!);
    markBuyer({ id: "maya", name: "Maya", saved: true }, "NONE");
    expect(counts(now())).toBe(true);
    await wait(200);
    // One that was read in that moment may not know of it yet.
    expect([counts(early), counts(now())]).toEqual([true, true]);
    await wait(3_600_000);
    expect([counts(early), counts(now())]).toEqual([true, false]);
  });

  it("lets a list win that knows of a later change, as when somebody goes on with the phone within seconds", async () => {
    const { isSince, markBuyer, sinceNow } = await load();
    markBuyer({ id: "maya", name: "Maya", saved: true }, "NONE");
    await wait(200);
    const mine = sinceNow("maya")!;
    const list = new Date(Date.parse(mine.changedAt!) + 1_000).toISOString();
    const counts = (knew: string) => isSince(list, mine, knew);
    expect([counts(new Date(Date.parse(mine.changedAt!) + 500).toISOString()), counts(mine.changedAt!), counts("2026-01-01T00:00:00.000Z")]).toEqual([false, false, true]);
    expect(isSince(list, { ...mine, sending: true }, list)).toBe(true);
  });

  it("takes whoever was hidden out of a list by the card, also when somebody goes on within seconds and the answer gets lost", async () => {
    const { hideBuyer, isAway } = await load();
    const away = () => isAway("maya", read("maya").changedAt);
    hideBuyer("maya", { name: "Maya" });
    expect(away()).toBe(true);
    await wait(200);
    // A comparison can be read again with somebody who is hidden.
    expect([isAway("maya", null), away()]).toEqual([true, true]);
    server.mode = "silent";
    said.at(-1)!.action!.onClick!();
    await wait(200);
    expect([said.at(-1)!.text, away()]).toEqual(["LiberDoor didn't answer. Try again.", false]);
  });

  it("counts once, however often somebody presses: only the last one is sent after the first", async () => {
    const { markBuyer } = await load();
    markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
    markBuyer({ id: "maya", name: "Maya", saved: true }, "NONE");
    markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
    await wait(1_000);
    expect(server.posts).toHaveLength(1);
    expect(said.map(({ text }) => text)).toEqual(["Maya saved"]);
    expect(read("maya").saved).toBe(true);
  });

  it("arrives before a list is read again, which would lack whoever was saved", async () => {
    const { markBuyer, onceSent } = await load();
    const lists: boolean[] = [];
    const readList = () => void lists.push(read("maya").saved);
    onceSent(readList);
    markBuyer({ hidden: true, id: "maya", name: "Maya", saved: false }, "NONE");
    markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
    onceSent(readList);
    await wait(1_000);
    markBuyer({ id: "maya", name: "Maya", saved: true }, "NONE");
    await wait(1_000);
    expect(lists).toEqual([false, true]);
  });

  it("that fails changes nothing, also not that somebody was hidden", async () => {
    const { markBuyer } = await load();
    other("maya", { mark: "HIDDEN" });
    server.mode = "down";
    markBuyer({ hidden: true, id: "maya", name: "Maya", saved: false }, "SAVED");
    expect(await shown("maya", read("maya"))).toMatchObject({ hidden: false, saved: true });
    await wait(200);
    expect(await shown("maya", read("maya"))).toMatchObject({ hidden: true, saved: false });
    expect(said.map(({ text }) => text)).toEqual(["LiberDoor didn't answer. Try again."]);
    vi.stubGlobal("navigator", { onLine: false });
    markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
    await wait(200);
    expect(said.at(-1)!.text).toBe("You seem to be offline. Try again when you're connected.");
  });
});

describe("the numbers of the map", () => {
  it("are out of date once the server has hidden somebody or shows them again, wherever that was pressed, and not after a heart or a note", async () => {
    const { markBuyer, noteBuyer, recountedAt } = await load();
    markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
    void noteBuyer("maya", "Wants a pool", [""]);
    await wait(200);
    expect(recountedAt()).toBe(0);
    // Hidden long before this page was loaded.
    other("omar", { mark: "HIDDEN" });
    markBuyer({ hidden: true, id: "omar", name: "Omar", saved: false }, "NONE");
    expect(recountedAt()).toBe(0);
    await wait(200);
    expect(Date.now() - recountedAt()).toBe(100);
  });

  it("are out of date as well when somebody is hidden and shown again before the server has the first of it", async () => {
    const { markBuyer, recountedAt } = await load();
    markBuyer({ id: "maya", name: "Maya", saved: false }, "HIDDEN");
    await wait(50);
    markBuyer({ hidden: true, id: "maya", name: "Maya", saved: false }, "NONE");
    await wait(1_000);
    // The first is there after 100, the second after 200: a list that was read in between lacks her.
    expect([server.posts.length, Date.now() - recountedAt()]).toEqual([2, 850]);
  });
});

describe("the undo", () => {
  const undo = () => said.at(-1)!.action!.onClick!();

  it("names who it is about, and puts somebody back in the same place of the list", async () => {
    const { markBuyer } = await load();
    other("maya", { mark: "SAVED" });
    const first = savedAt("maya");
    await wait(86_400_000);
    markBuyer({ id: "maya", name: "Maya", saved: true }, "NONE");
    await wait(200);
    expect(said.at(-1)).toMatchObject({ about: "maya", text: "Maya removed from Saved" });
    undo();
    await wait(200);
    expect([read("maya").saved, savedAt("maya")]).toEqual([true, first]);
  });

  it("hides somebody again whose heart was pressed on their page", async () => {
    const { markBuyer } = await load();
    other("maya", { mark: "HIDDEN" });
    markBuyer({ hidden: true, id: "maya", name: "Maya", saved: false }, "SAVED");
    await wait(200);
    expect([said.at(-1)!.text, read("maya").hidden]).toEqual(["Maya saved", false]);
    undo();
    await wait(200);
    expect(read("maya")).toMatchObject({ hidden: true, saved: false });
    markBuyer({ hidden: true, id: "maya", name: "Maya", saved: false }, "NONE");
    await wait(200);
    expect(said.at(-1)!.text).toBe("Maya is no longer hidden");
  });

  it("goes as soon as something else is pressed about the same buyer, not only when the server has that", async () => {
    const { markBuyer } = await load();
    markBuyer({ hidden: true, id: "maya", name: "Maya", saved: false }, "NONE");
    markBuyer({ hidden: true, id: "omar", name: "Omar", saved: false }, "NONE");
    await wait(200);
    markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
    expect(said.map(({ action, text }) => [text, Boolean(action)])).toEqual([["Maya is no longer hidden", false], ["Omar is no longer hidden", true]]);
  });

  it("goes when this tab learns that somebody went on elsewhere, and stays when only a note was written", async () => {
    const { markBuyer, noteBuyer } = await load();
    markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
    await wait(200);
    void noteBuyer("maya", "Wants a pool", [""]);
    await wait(200);
    expect(said).toMatchObject([{ action: { label: "Undo" }, text: "Maya saved" }]);
    other("maya", { mark: "HIDDEN" });
    void noteBuyer("maya", "Not in May", ["Wants a pool"]);
    await wait(200);
    expect(said).toEqual([{ about: "maya", text: "Maya saved" }]);
  });
});

describe("a visit", () => {
  const visit = async (updatedAt: string | null = null) => (await load()).viewBuyer("maya", { asOf: new Date().toISOString(), updatedAt });

  it("counts from when the server has it, by the clock of the server: a list of who was opened is read again then", async () => {
    const { sinceNow } = await load();
    server.mode = "down";
    await visit();
    await wait(61_000);
    expect(sinceNow("maya")).toBeUndefined();
    server.mode = "up";
    await visit();
    await wait(200);
    expect(sinceNow("maya")).toMatchObject({ changedAt: read("maya").changedAt, viewedAt: read("maya").viewedAt });
  });

  it("there and back again within a minute is one, unless something is new", async () => {
    await visit();
    await wait(30_000);
    await visit();
    expect(server.posts).toHaveLength(1);
    await visit(new Date().toISOString());
    expect(server.posts).toHaveLength(2);
    await wait(61_000);
    await visit();
    expect(server.posts).toHaveLength(3);
  });

  it("counts again while the page stays open, once the last one is half a day ago or never arrived", async () => {
    const { visitIsDue } = await load();
    const viewed = [null, "2026-12-24T07:59:59.000Z", "2026-12-24T08:00:00.000Z"];
    expect(viewed.map((viewedAt) => visitIsDue(viewedAt, "2026-12-24T20:00:00.000Z"))).toEqual([true, true, false]);
  });
});

it("somebody else in the same tab gets nothing of the first person", async () => {
  const { markBuyer, sinceNow } = await load();
  markBuyer({ id: "maya", name: "Maya", saved: false }, "SAVED");
  await wait(200);
  markBuyer({ id: "ben", name: "Ben", saved: false }, "HIDDEN");
  enter("B");
  expect([sinceNow("maya"), sinceNow("ben")]).toEqual([undefined, undefined]);
  said.length = 0;
  await wait(1_000);
  // The answer to the first person comes too late.
  expect([sinceNow("ben"), said]).toEqual([undefined, []]);
});
