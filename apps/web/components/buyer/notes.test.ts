import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enter, happens, openTab, other, read, said, server, startAnew, tab, wait } from "./marks.test-helper";

vi.mock("../ui/toast", () => ({
  toast: (text: string, action?: (typeof said)[number]["action"], about?: string) => said.push({ about, action, text }), toastRefusal: ({ message }: Error) => said.push({ text: message }),
}));
vi.mock("../../lib/whose-tab", () => ({ currentPerson: () => tab.person, onPersonChange: (listener: () => void) => tab.listeners.push(listener), PERSON_HEADER: "x-liber-person", tabChannel: () => undefined }));

/** The field on a buyer's page, as <Note> uses it. */
async function open(id: string, name = "Maya") {
  const [{ bringBack, draftNow, inField, showNote, typeNote }, { sinceNow, withSince }] = await Promise.all([import("./notes"), import("./marks")]);
  const page = read(id);
  const note = () => withSince(page, sinceNow(id)).note ?? "";
  const leave = showNote(id);
  bringBack();
  let typed: string | null = null;
  const value = () => inField(draftNow(id), typed, note());
  const set = (text: string) => typeNote(id, name, (typed = text), note());
  await wait(1);
  return {
    leave: async () => { leave(); await wait(1); },
    problem: () => draftNow(id)?.problem?.code,
    set,
    type: (more: string) => { for (const key of more) set(value() + key); },
    value,
  };
}
const texts = () => said.map(({ text }) => text);
const sent = () => server.posts.map(({ note }) => note);

beforeEach(startAnew);
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("a note", () => {
  it("goes out after a pause, once, and again when something was typed meanwhile", async () => {
    const page = await open("maya");
    page.type("Wants a pool");
    await wait(700);
    expect(server.posts).toEqual([]);
    await wait(150);
    page.type(" and a garage");
    await wait(2_000);
    expect(sent()).toEqual(["Wants a pool", "Wants a pool and a garage"]);
    expect(read("maya").note).toBe("Wants a pool and a garage");
    page.set("");
    await wait(2_000);
    expect(read("maya").note).toBeNull();
  });

  it("typed and taken back again sends nothing", async () => {
    other("maya", { note: "Call" });
    const page = await open("maya");
    page.type("x");
    page.set("Call ");
    await wait(2_000);
    expect(server.posts).toEqual([]);
  });

  it("keeps the blank at its end, so whoever stopped after a word goes on typing", async () => {
    const page = await open("maya");
    page.type("Wants ");
    await wait(2_000);
    expect([page.value(), read("maya").note]).toEqual(["Wants ", "Wants"]);
    page.type("a pool\n");
    await wait(2_000);
    expect([page.value(), read("maya").note]).toEqual(["Wants a pool\n", "Wants a pool"]);
  });

  it("goes out when the window closes, also what was typed while an earlier text was on its way", async () => {
    const page = await open("maya");
    page.type("Wants a pool");
    await wait(850);
    page.type(" and a garage");
    happens("pagehide");
    happens("pagehide");
    expect(sent()).toEqual(["Wants a pool", "Wants a pool and a garage"]);
    await wait(2_000);
    expect(read("maya").note).toBe("Wants a pool and a garage");
  });
});

describe("a note without a connection", () => {
  it("goes out once there is one, also from a page that was left, and is told about once", async () => {
    server.mode = "down";
    tab.online = false;
    const page = await open("maya");
    page.type("Wants a pool");
    await wait(1_500);
    expect([page.problem(), texts()]).toEqual(["OFFLINE", []]);
    await page.leave();
    await open("ben", "Ben");
    await wait(600_000);
    expect(texts()).toEqual(["Your note about Maya isn't saved yet. You seem to be offline."]);
    // Less often as time goes by.
    expect(server.posts.length).toBeLessThan(20);
    server.mode = "up";
    tab.online = true;
    happens("online");
    await wait(200);
    expect(read("maya").note).toBe("Wants a pool");
    const { length } = server.posts;
    await wait(600_000);
    expect(server.posts).toHaveLength(length);
  });

  it("is still there after the window was closed, and goes out on the next visit", async () => {
    server.mode = "down";
    const page = await open("maya");
    page.type("Wants a pool");
    await wait(1_500);
    server.mode = "up";
    vi.resetModules();
    openTab();
    const again = await open("maya");
    expect(again.value()).toBe("Wants a pool");
    await wait(200);
    expect(read("maya").note).toBe("Wants a pool");
    vi.resetModules();
    openTab();
    const { length } = server.posts;
    await open("ben");
    await wait(2_000);
    expect(server.posts).toHaveLength(length);
  });

  it("that arrived without an answer is not taken for somebody else's", async () => {
    const page = await open("maya");
    server.mode = "silent";
    page.type("Wants a pool");
    await wait(1_000);
    page.type(" and a garage");
    server.mode = "up";
    await wait(2_000);
    expect([page.value(), read("maya").note, texts()]).toEqual(["Wants a pool and a garage", "Wants a pool and a garage", []]);
  });

  it("waits for somebody to log in again beside the page", async () => {
    server.person = "";
    const page = await open("maya");
    page.type("Wants a pool");
    await wait(60_000);
    expect([page.problem(), server.posts.length]).toEqual(["SIGNED_OUT", 1]);
    await page.leave();
    expect(said).toMatchObject([{ action: { href: "/login?next=%2Fsaved", label: "Log in" }, text: "Your note about Maya isn't saved yet. You're logged out. Log in again." }]);
    server.person = "A";
    happens("focus");
    await wait(200);
    expect(read("maya").note).toBe("Wants a pool");
  });
});

describe("a note that is too long", () => {
  it("says so when its page is left, and waits there", async () => {
    const page = await open("maya");
    page.type("Wants a pool");
    await wait(1_000);
    page.set("x".repeat(501));
    await wait(2_000);
    await page.leave();
    expect(said).toMatchObject([{ action: { href: "/buyers/maya", label: "Shorten it" }, text: "Your note about Maya is too long and isn't saved." }]);
    expect(read("maya").note).toBe("Wants a pool");
    const again = await open("maya");
    expect(again.value()).toHaveLength(501);
    // Counted as the server counts: these are 500.
    again.set(`${"🏡".repeat(500)}  `);
    await wait(2_000);
    expect(read("maya").note).toBe("🏡".repeat(500));
  });
});

describe("the same note on two devices", () => {
  it("keeps both texts, one under the other, and says so", async () => {
    other("maya", { note: "Call in May" });
    const page = await open("maya");
    other("maya", { note: "Call in May. Has a dog" });
    page.type(", after noon");
    await wait(2_000);
    expect(page.value()).toBe("Call in May. Has a dog\nCall in May, after noon");
    expect(read("maya").note).toBe("Call in May. Has a dog\nCall in May, after noon");
    const { isJoinedNow } = await import("./notes");
    expect([isJoinedNow("maya"), texts()]).toEqual([true, []]);
    await page.leave();
    expect(isJoinedNow("maya")).toBe(false);
  });

  it("holds each text once, and tells whoever has left the page", async () => {
    const page = await open("maya");
    other("maya", { note: "Call" });
    page.type("Call her in May");
    await wait(2_000);
    expect([page.value(), read("maya").note, texts()]).toEqual(["Call her in May", "Call her in May", []]);
    other("maya", { note: "Call her in May or June" });
    server.delay = 500;
    page.set("Call her in May");
    page.set("Call her");
    await page.leave();
    await wait(2_000);
    expect(read("maya").note).toBe("Call her in May or June");
    expect(said).toMatchObject([{ action: { href: "/buyers/maya" }, text: "Your note about Maya was also changed somewhere else. Both texts are in it now." }]);
  });
});

it("a buyer's note about a home goes to its invite, and a page read before it shows the newest one", async () => {
  const { bringBack, draftNow, homeNote, homeNoteNow, showNote, typeNote } = await import("./notes");
  const id = homeNote("oak");
  const leave = showNote(id);
  for (const text of ["Noisy street", "Noisy street, good light"]) {
    typeNote(id, "12 Oak Street", text, homeNoteNow("oak", ""));
    await wait(2_000);
    expect([draftNow(id), homeNoteNow("oak", ""), homeNoteNow("oak", "From the tablet")]).toEqual([undefined, text, "From the tablet"]);
  }
  expect(server.posts.map(({ id: about, note }) => [about, note])).toEqual([[id, "Noisy street"], [id, "Noisy street, good light"]]);
  // Changed elsewhere, and the page is left before the answer is there.
  other(id, { note: "Call the agent" });
  typeNote(id, "12 Oak Street", "Quiet street", "Noisy street, good light");
  leave();
  await wait(3_000);
  expect(read(id).note).toBe("Call the agent\nQuiet street");
  expect(said.at(-1)).toMatchObject({ action: { href: "/buyer/invites/oak" }, text: expect.stringContaining("Your note about 12 Oak Street was also changed") });
  enter("B");
  await wait(1);
  bringBack();
  expect(homeNoteNow("oak", "")).toBe("");
});

it("somebody else in the same tab neither sees nor sends what the first person typed", async () => {
  server.person = "";
  const page = await open("maya");
  page.type("Offer 1.1M at most");
  await wait(1_000);
  enter("B");
  happens("focus");
  await wait(2_000);
  expect([page.value(), read("maya").note, Object.keys(localStorage)]).toEqual(["", null, []]);
  page.type("Mine");
  await wait(2_000);
  expect([server.rows.get("A maya"), read("maya").note]).toEqual([undefined, "Mine"]);
});
