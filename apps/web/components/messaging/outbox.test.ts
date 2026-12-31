import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { A, C, closeBrowser, later, line, openBrowser, refusal, thread, type Browser, type Page } from "./browser.test-helper";

const MINUTE = 60_000;
let browser: Browser;
let page: Page;
/** What has arrived at the server, and in how many tries. */
let arrived: { body: string; clientMessageId: string }[];
let tries: number;
/** What it says to the next messages instead of taking them. */
let trouble: (() => unknown)[];
/** Whether LiberDoor can be reached at all. */
let isUp: boolean;

const lost = () => { throw new TypeError("Failed to fetch"); };
const take = ({ body, clientMessageId }: { body?: string; clientMessageId?: string }) => {
  const before = arrived.findIndex((one) => one.clientMessageId === clientMessageId);
  if (before < 0) arrived.push({ body: body!, clientMessageId: clientMessageId! });
  return { line: line(-(before < 0 ? arrived.length : before + 1), { clientId: clientMessageId, text: body }) };
};
const waiting = () => (page.known().outbox[A] ?? []).map(({ error, text }) => (error ? `${text}: ${error.message || "Not sent"}` : text));
const words = () => arrived.map(({ body }) => body);

beforeEach(async () => {
  browser = openBrowser();
  [arrived, tries, trouble, isUp] = [[], 0, [], true];
  browser.answer = (path, body) => {
    if (!isUp) lost();
    if (!path.endsWith("/messages")) return thread(arrived.map((one, index) => line(-(index + 1), { clientId: one.clientMessageId, text: one.body })));
    tries += 1;
    const problem = trouble.shift();
    return problem ? problem() : take(body!);
  };
  page = await browser.load();
});
afterEach(closeBrowser);

describe("sending", () => {
  it("shows a message at once and takes it away only when the server has it", async () => {
    page.send(A, "Hello");
    expect(waiting()).toEqual(["Hello"]);
    await later(1);
    expect(words()).toEqual(["Hello"]);
    expect(waiting()).toEqual([]);
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it("tries again with the same id, and in the order it was written", async () => {
    trouble = [lost, lost];
    page.send(A, "First");
    page.send(A, "Second");
    const { clientId } = page.known().outbox[A]![0]!;
    await later(5_000);
    expect(words()).toEqual(["First", "Second"]);
    expect(arrived[0]!.clientMessageId).toBe(clientId);
  });

  it("asks when LiberDoor is there and a message still doesn't get through, and takes it along when somebody writes on", async () => {
    trouble = [lost, lost, lost, lost];
    page.send(A, "Could we meet at ten?");
    await later(15_000);
    expect(waiting()).toEqual(["Could we meet at ten?: Not sent"]);
    page.send(A, "Or is that too early?");
    await later(10);
    expect(words()).toEqual(["Could we meet at ten?", "Or is that too early?"]);
    expect(waiting()).toEqual([]);
  });

  it("only waits while LiberDoor doesn't answer at all, and goes on by itself", async () => {
    isUp = false;
    page.send(A, "Hello");
    await later(5 * MINUTE);
    expect(waiting()).toEqual(["Hello"]);
    expect(page.known().reach).toBe("away");
    isUp = true;
    await later(15_000);
    expect(words()).toEqual(["Hello"]);
  });

  it("waits quietly while there is no network, and asks when that took too long", async () => {
    browser.network(false);
    page.send(A, "Hello");
    await later(10 * MINUTE);
    expect(waiting()).toEqual(["Hello"]);
    browser.network(true);
    await later(1);
    expect(words()).toEqual(["Hello"]);
    browser.network(false);
    page.send(A, "Running ten minutes late");
    await later(31 * MINUTE);
    expect(waiting()).toEqual(["Running ten minutes late: Not sent"]);
    browser.network(true);
    await later(MINUTE);
    expect(words()).toEqual(["Hello"]);
  });

  it("waits as long as the server says when there were too many, and says so once when that doesn't help", async () => {
    const tooMany = () => refusal(429, "RATE_LIMITED", "Too many messages. Try again in a moment.", { "Retry-After": "20" });
    trouble = [tooMany];
    page.send(A, "First");
    page.send(A, "Second");
    await later(19_000);
    expect([waiting(), tries]).toEqual([["First", "Second"], 1]);
    await later(1_100);
    expect(words()).toEqual(["First", "Second"]);
    trouble = [tooMany, tooMany];
    page.send(A, "Third");
    await later(20_100);
    expect(waiting()).toEqual(["Third: Too many messages. Try again in a moment."]);
  });

  it("keeps a refused message with the reason, and what was written after it, until somebody decides", async () => {
    trouble = [() => refusal(409, "CONFLICT", "This chat has ended.")];
    page.send(A, "First");
    page.send(A, "Second");
    await later(1);
    expect(waiting()).toEqual(["First: This chat has ended.", "Second: This chat has ended."]);
    // LiberDoor was away for a moment and is there again. That changes nothing about a refusal.
    page.setReach("away");
    page.setReach("");
    await later(1);
    expect(tries).toBe(1);
    page.discard(A, page.known().outbox[A]![0]!.clientId);
    page.sendAgain(A);
    await later(1);
    expect(words()).toEqual(["Second"]);
  });

  it("goes on once the same person is logged in again", async () => {
    trouble = [() => refusal(401, "SIGNED_OUT", "Log in to go on.")];
    page.send(A, "Hello");
    await later(1);
    expect(waiting()).toEqual(["Hello: Log in to go on."]);
    page.setReach("out");
    await page.readThread(A);
    await later(1);
    expect(words()).toEqual(["Hello"]);
  });

  it("asks when it took long to log in again, here or in another tab, and no longer says to log in", async () => {
    const { answer } = browser;
    browser.answer = () => refusal(401, "SIGNED_OUT", "Log in to go on.");
    page.send(A, "Is Saturday fine?");
    await later(45 * MINUTE);
    page.send(A, "Or Sunday?");
    await later(1);
    expect(waiting()).toEqual(["Is Saturday fine?: Log in to go on.", "Or Sunday?: Log in to go on."]);
    browser.answer = answer;
    const asks = ["Is Saturday fine?: Not sent", "Or Sunday?: Not sent"];
    const reloaded = await browser.load();
    await page.readThread(A);
    await later(1);
    expect(waiting()).toEqual(asks);
    page = reloaded;
    expect(waiting()).toEqual(asks);
    expect(tries).toBe(0);
  });
});

describe("what is kept on this computer", () => {
  it("sends after a reload what had not arrived, with the same id", async () => {
    trouble = [lost, lost, lost, lost];
    page.send(A, "Hello");
    const { clientId } = page.known().outbox[A]![0]!;
    await later(15_000);
    page = await browser.load();
    await later(1);
    expect(arrived).toEqual([{ body: "Hello", clientMessageId: clientId }]);
  });

  it("asks first when that was long ago", async () => {
    trouble = [lost, lost, lost, lost];
    page.send(A, "Running ten minutes late");
    await later(120 * MINUTE);
    page = await browser.load();
    await later(1);
    expect(words()).toEqual([]);
    expect(waiting()).toEqual(["Running ten minutes late: Not sent"]);
  });

  it("never sends what was written later before what waits for an answer: it can be about that", async () => {
    browser.network(false);
    page.send(A, "The gate is on Elm Street");
    await later(29 * MINUTE);
    page.send(A, "No, sorry, on Oak Street");
    await later(3 * MINUTE);
    const both = ["The gate is on Elm Street: Not sent", "No, sorry, on Oak Street: Not sent"];
    browser.network(true);
    page = await browser.load();
    await later(1);
    expect([words(), waiting()]).toEqual([[], both]);
    // Somebody who writes on has seen them.
    page.send(A, "See you there");
    await later(1);
    expect([words(), waiting()]).toEqual([["See you there"], both]);
    page.sendAgain(A);
    await later(1);
    expect(words().slice(1)).toEqual(["The gate is on Elm Street", "No, sorry, on Oak Street"]);
  });

  it("knows what had arrived in the moment in which the page was closed", async () => {
    trouble = [() => new Promise(() => undefined)];
    page.send(A, "See you at ten");
    await later(1);
    take({ body: "See you at ten", clientMessageId: page.known().outbox[A]![0]!.clientId });
    await later(31 * MINUTE);
    page = await browser.load();
    await later(10);
    expect(waiting()).toEqual([]);
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it("brings back a draft, but nothing of the person who was here before", async () => {
    page.keepDraft(A, "Is the garage");
    page = await browser.load();
    expect(page.known().drafts).toEqual({ [A]: "Is the garage" });
    page.keepDraft(A, "Secret");
    page = await browser.load("dean");
    expect(page.known().drafts).toEqual({});
    expect(Object.keys(localStorage)).toEqual([]);
  });
});

describe("another tab of this browser", () => {
  const told = (key: string, oldValue: string | null, newValue: string | null) =>
    window.dispatchEvent(Object.assign(new Event("storage"), { key: `liber-chat:maya:${key}`, newValue, oldValue }));

  it("has sent or deleted a message that waited here as well", async () => {
    isUp = false;
    page.send(A, "Hello");
    await later(1);
    told(`out:${page.known().outbox[A]![0]!.clientId}`, "{}", null);
    expect(waiting()).toEqual([]);
    isUp = true;
    await later(MINUTE);
    expect(words()).toEqual([]);
  });

  it("was closed before its message got through, so this one shows and sends it", async () => {
    const late = JSON.stringify({ at: new Date().toISOString(), clientId: C, conversationId: A, text: "I'm running ten minutes late" });
    browser.network(false);
    localStorage.setItem(`liber-chat:maya:out:${C}`, late);
    told(`out:${C}`, null, late);
    // As long as it takes the other one to send it, if it is still there.
    await later(14_000);
    expect(waiting()).toEqual([]);
    await later(MINUTE);
    expect(waiting()).toEqual(["I'm running ten minutes late"]);
    browser.network(true);
    await later(1);
    expect([arrived, waiting(), Object.keys(localStorage)]).toEqual([[{ body: "I'm running ten minutes late", clientMessageId: C }], [], []]);
    // And nothing is left to do when it did send it.
    told(`out:${C}`, null, late);
    await later(MINUTE);
    expect([tries, waiting()]).toEqual([1, []]);
  });

  it("goes on with a draft, unless something else is being written here", () => {
    const box: string[] = [];
    page.onOtherBox((_id, text) => box.push(text));
    page.keepDraft(A, "Is the");
    told(`draft:${A}`, "Is the", "Is the garage");
    expect(box).toEqual(["Is the garage"]);
    page.keepDraft(A, "Is the roof new?");
    told(`draft:${A}`, "Is the garage", null);
    expect(box).toEqual(["Is the garage"]);
    told(`draft:${"0".repeat(8)}`, null, "In another chat");
    expect(page.known().drafts["0".repeat(8)]).toBe("In another chat");
  });

  it("only shows what is being written there, because that tab is a letter further already", () => {
    const kept = `liber-chat:maya:draft:${A}`;
    localStorage.setItem(kept, "Is");
    told(`draft:${A}`, null, "I");
    expect(page.wordsFor(A, "I")).toBe("I");
    expect(localStorage.getItem(kept)).toBe("Is");
    // What somebody typed here before the page was ready is their own.
    expect(page.wordsFor(A, "Hello")).toBe("Hello");
    expect(localStorage.getItem(kept)).toBe("Hello");
  });
});

it("keeps nothing in this tab once its person has logged out", async () => {
  isUp = false;
  page.keepDraft(A, "Is the garage");
  page.showDraft(A);
  page.send(A, "Hello");
  await later(1);
  page.belongTo("");
  expect(page.known()).toMatchObject({ drafts: {}, outbox: {}, threads: {} });
  // What waits on this computer is hers. It goes as soon as somebody else writes here.
  expect(Object.keys(localStorage)).toHaveLength(2);
  page.belongTo("dean");
  page.enter();
  expect(Object.keys(localStorage)).toEqual([]);
});

describe("on the other pages of LiberDoor", () => {
  /** Somebody closes Messages with this, and comes back so many minutes later to another page. */
  async function comeBack(minutes: number, text = "I'm running ten minutes late") {
    trouble = [lost, lost, lost, lost];
    page.send(A, text);
    await later(minutes * MINUTE);
    expect(page.isWaiting()).toBe(true);
    location.pathname = "/";
    page = await browser.load();
    await later(1);
  }

  it("what waits goes out as well, and nothing is said about it", async () => {
    await comeBack(5);
    expect([words(), browser.said, page.isWaiting()]).toEqual([["I'm running ten minutes late"], [], false]);
  });

  it("somebody hears what was not sent, with each visit until they have seen it in its chat", async () => {
    await comeBack(40);
    await later(MINUTE);
    const said = ["Your message to Nora wasn't sent.", `/messages/${A}`];
    expect([words(), browser.said]).toEqual([[], [said]]);
    page = await browser.load();
    await later(1);
    expect(browser.said).toEqual([said, said]);
    page.sawFailed(A);
    page = await browser.load();
    await later(1);
    expect(browser.said).toHaveLength(2);
    // Whoever tries it again wants to know again.
    trouble = [() => refusal(409, "CONFLICT", "This chat has ended.")];
    page.sendAgain(A);
    await later(1);
    expect(browser.said).toEqual([said, said, said]);
  });

  it("what they have seen and goes out again by itself is said again when it is refused for good", async () => {
    trouble = [() => refusal(401, "SIGNED_OUT", "You're logged out. Log in again."), () => refusal(409, "CONFLICT", "This chat has ended.")];
    page.send(A, "Hello");
    await later(1);
    page.sawFailed(A);
    location.pathname = "/";
    page = await browser.load();
    await later(1);
    expect(browser.said).toEqual([["Your message to Nora wasn't sent.", `/messages/${A}`]]);
  });

  it("nothing is said about a message that had arrived when the page was closed", async () => {
    page.send(A, "See you at ten");
    await later(1);
    localStorage.setItem(`liber-chat:maya:out:${arrived[0]!.clientMessageId}`, JSON.stringify({ at: new Date().toISOString(), clientId: arrived[0]!.clientMessageId, conversationId: A, text: "See you at ten" }));
    await later(40 * MINUTE);
    location.pathname = "/";
    page = await browser.load();
    await later(1);
    expect([words(), browser.said, page.isWaiting()]).toEqual([["See you at ten"], [], false]);
  });

  it("a refusal is said when somebody has gone on to another page, and not in Messages, which shows it", async () => {
    const ended = () => refusal(409, "CONFLICT", "This chat has ended.");
    trouble = [ended, ended];
    page.send(A, "Hello");
    await later(1);
    expect(browser.said).toEqual([]);
    page.discard(A);
    page.send(A, "Hello?");
    location.pathname = "/tours";
    await later(1);
    expect(browser.said).toEqual([["Your message to Nora wasn't sent.", `/messages/${A}`]]);
  });

  it("what could not be said at once is said on the next page, and only once", async () => {
    const said = ["Your message to Nora wasn't sent.", `/messages/${A}`];
    trouble = [() => refusal(409, "CONFLICT", "This chat has ended.")];
    page.send(A, "Hello");
    await later(1);
    // They were in another chat when it was refused.
    expect(browser.said).toEqual([]);
    location.pathname = "/tours";
    page.enter();
    page.enter();
    await later(1);
    expect(browser.said).toEqual([said]);
    // Only LiberDoor knows whose chat it is, and does not answer when the page opens.
    isUp = false;
    page = await browser.load();
    await later(MINUTE);
    expect(browser.said).toEqual([said]);
    isUp = true;
    page.enter();
    await later(1);
    expect(browser.said).toEqual([said, said]);
  });

  it("a draft is nothing that waits, and neither is what somebody else has written here", async () => {
    page.keepDraft(A, "Is the garage");
    expect(page.isWaiting()).toBe(false);
    isUp = false;
    page.send(A, "Hello");
    expect(page.isWaiting()).toBe(true);
    page.belongTo("dean");
    expect(page.isWaiting()).toBe(false);
  });
});
