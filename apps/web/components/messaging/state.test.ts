import { beforeEach, describe, expect, it } from "vitest";
import type { Tour } from "../../lib/tour-times";
import { lastOf } from "./arrange";
import type { Chat, Line, Thread } from "./chat";
import {
  BY_PAGE, forgetEverything, known, letGo, markSeen, newsBeside, publish, receiveChats, receiveOwn, receivePage, receiveThread, receiveVisit, rowsOf, takeNumber, toldSeen,
} from "./state";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 24, 12, minute)).toISOString();
const chat = (more: Partial<Chat> = {}) => ({
  answered: true, archived: false, id: "one", last: { at: at(1), text: "Hi", you: false }, lastSeq: 1, moderatedAt: null, muted: false, newsSeq: more.lastSeq ?? 1,
  readSeq: 0, state: { kind: "open" }, unread: 1, ...more,
}) as Chat;
/** Lines of these numbers. The reader's own are negative. */
const lines = (...numbers: number[]) => numbers.map((number): Line => {
  const seq = Math.abs(number);
  return { at: at(seq), by: number < 0 ? "me" : "them", id: `line ${seq}`, seq, text: "" };
});
const thread = (some: Line[], more: Partial<Thread & { chat: Chat }> = {}): Thread =>
  ({ at: at(30), chat: chat({ lastSeq: some.at(-1)!.seq, newsSeq: lastOf(some, ({ by }) => by === "them")?.seq ?? 0 }), letters: {}, lines: some, more: false, next: null, reminder: null, tours: [], ...more });
const page = (rows: Chat[], next: string | null = null) => ({ at: at(30), next, rows });
const numbersOf = (id: string) => known().threads[id]!.lines.map(({ seq }) => seq);

beforeEach(forgetEverything);

describe("what counts as read", () => {
  it("is told to the server also when a page shows the chat before its lines are known here", () => {
    receivePage("all", page([chat()]), BY_PAGE);
    expect(markSeen("one", 1)).toBe(true);
    expect(known().chats.one!.unread).toBe(0);
    // An invite is counted with the invites, but its seller hears that it was seen.
    receiveChats([chat({ answered: false, id: "invite", unread: 0 })], takeNumber(), at(30));
    expect(markSeen("invite", 1)).toBe(true);
  });

  it("goes as far as the reader got, and is told only when something of the other person was among it", () => {
    receiveThread(thread(lines(1, -2, 3, 4)), BY_PAGE, "newest");
    expect(markSeen("one", 3)).toBe(true);
    expect(known().chats.one).toMatchObject({ readSeq: 3, unread: 1 });
    expect(markSeen("one", 2)).toBe(false);
    expect(markSeen("one", 4)).toBe(true);
    receiveThread(thread(lines(-5)), takeNumber(), "after");
    expect(markSeen("one", 5)).toBe(false);
  });

  it("stays read when an answer comes that was written before", () => {
    receiveThread(thread(lines(1)), BY_PAGE, "newest");
    markSeen("one", 1);
    receiveChats([chat({ lastSeq: 2, unread: 2 })], takeNumber(), at(31));
    expect(known().chats.one).toMatchObject({ readSeq: 1, unread: 1 });
  });

  it("becomes unread again when another window says so, but not by an answer from before the server had heard of it", () => {
    receiveThread(thread(lines(1)), BY_PAGE, "newest");
    markSeen("one", 1);
    toldSeen("one", 1, at(33));
    receiveChats([chat()], takeNumber(), at(32));
    expect(known().chats.one).toMatchObject({ readSeq: 1, unread: 0 });
    receiveChats([chat()], takeNumber(), at(34));
    expect(known().chats.one).toMatchObject({ readSeq: 0, unread: 1 });
    expect(markSeen("one", 1)).toBe(true);
  });

  it("is counted as the server counts it: what somebody wrote, or 1 for what they only did", () => {
    const [done, more] = lines(3, 4).map((line) => ({ ...line, event: "TOUR_CONFIRMED" as const }));
    receiveThread(thread([...lines(1, 2), done!, more!, ...lines(5, 6)]), BY_PAGE, "newest");
    const left = [1, 4, 5, 6].map((seq) => { markSeen("one", seq); return known().chats.one!.unread; });
    expect(left).toEqual([3, 2, 1, 0]);
    receiveThread(thread([{ ...lines(7)[0]!, event: "TOUR_DECLINED" }, { ...lines(8)[0]!, event: "TOUR_PROPOSED" }]), takeNumber(), "after");
    markSeen("one", 7);
    expect(known().chats.one).toMatchObject({ newsSeq: 8, readSeq: 7, unread: 1 });
  });
});

describe("answers that overtake each other", () => {
  it("only the one that was asked for last says how a chat stands", () => {
    const [first, second] = [takeNumber(), takeNumber()];
    receiveChats([chat({ muted: true })], second, at(30));
    receiveChats([chat({ muted: false })], first, at(31));
    expect(known().chats.one!.muted).toBe(true);
  });

  it("lines of an old answer still fill in what is missing", () => {
    receiveThread(thread(lines(1, 2)), BY_PAGE, "newest");
    const [first, second] = [takeNumber(), takeNumber()];
    receiveThread(thread(lines(4)), second, "after");
    receiveThread(thread(lines(3)), first, "after");
    expect(numbersOf("one")).toEqual([1, 2, 3, 4]);
    expect(known().chats.one!.lastSeq).toBe(4);
  });
});

describe("a chat far behind", () => {
  it("asks for more until nothing is missing, and starts again rather than keep a hole", () => {
    receiveThread(thread(lines(1, 2)), BY_PAGE, "newest");
    expect(receiveThread(thread(lines(3, 4), { more: true }), takeNumber(), "after")).toBe("after");
    receiveThread(thread(lines(50, 51), { more: true }), takeNumber(), "newest");
    expect(numbersOf("one")).toEqual([50, 51]);
    expect(known().threads.one!.more).toBe(true);
  });
});

describe("a line that a search has found", () => {
  const target = { id: "one", key: 1, ready: false, seq: 10 };
  const start = (lastSeq = 50) => receiveThread(thread(lines(48, 49, 50), { chat: chat({ lastSeq }), more: true }), BY_PAGE, "newest");
  const around = (...numbers: number[]) => receiveVisit(thread(lines(...numbers), { chat: chat({ lastSeq: 50 }), more: numbers[0]! > 1 }), takeNumber(), "around");
  const visit = () => known().visit?.lines.map(({ seq }) => seq);

  it("is shown with what stands around it, and the newest part stays as it is", () => {
    start();
    publish({ target });
    around(9, 10, 11);
    expect([known().target!.ready, visit(), numbersOf("one")]).toEqual([true, [9, 10, 11], [48, 49, 50]]);
    receiveVisit(thread(lines(7, 8), { chat: chat({ lastSeq: 50 }), more: true }), takeNumber(), "before");
    receiveVisit(thread(lines(12, 13), { chat: chat({ lastSeq: 50 }), more: true }), takeNumber(), "after");
    expect(visit()).toEqual([7, 8, 9, 10, 11, 12, 13]);
  });

  it("is one with the newest part as soon as nothing is missing between them", () => {
    start();
    publish({ target: { ...target, seq: 46 } });
    around(45, 46);
    receiveVisit(thread(lines(47, 48), { chat: chat({ lastSeq: 50 }) }), takeNumber(), "after");
    expect([known().visit, numbersOf("one")]).toEqual([null, [45, 46, 47, 48, 49, 50]]);
    expect(known().threads.one!.more).toBe(true);
  });

  it("is forgotten when the reader has gone on before it came, also to another line of the same chat", () => {
    start();
    around(9, 10, 11);
    expect(known().visit).toBeNull();
    const early = takeNumber();
    publish({ target: { ...target, key: takeNumber(), seq: 30 } });
    receiveVisit(thread(lines(9, 10, 11), { chat: chat({ lastSeq: 50 }) }), early, "around");
    expect([known().target!.ready, known().visit]).toEqual([false, null]);
  });

  it("says how a tour stands now, whichever lines told of it last", () => {
    const tour = (status: Tour["status"]) => ({ tours: [{ id: "t", status }] as Tour[] });
    const status = () => known().about.one!.tours.t!.status;
    start();
    publish({ target });
    receiveVisit(thread(lines(9, 10, 11), { ...tour("PROPOSED"), chat: chat({ lastSeq: 50 }), more: true }), takeNumber(), "around");
    const early = takeNumber();
    // It was answered at the found line. Its answer is a line far below.
    receiveThread(thread(lines(51), tour("CONFIRMED")), takeNumber(), "after");
    expect(status()).toBe("CONFIRMED");
    receiveVisit(thread(lines(12), { ...tour("PROPOSED"), chat: chat({ lastSeq: 50 }), more: true }), early, "after");
    expect(status()).toBe("CONFIRMED");
    receiveVisit(thread(lines(13), { ...tour("CANCELLED"), chat: chat({ lastSeq: 52 }), more: true }), takeNumber(), "after");
    expect(status()).toBe("CANCELLED");
  });

  it("goes with what an admin has hidden since, whatever told of that", () => {
    const hidden = chat({ lastSeq: 50, moderatedAt: at(20) });
    const open = () => { start(); publish({ target: { ...target, key: takeNumber() } }); };
    const places = () => [known().target, known().visit];
    open();
    around(9, 10, 11);
    receiveThread(thread(lines(48, 49, 50), { chat: hidden, more: true }), takeNumber(), "newest");
    expect(places()).toEqual([null, null]);
    // Its lines were read before that, and come after it.
    open();
    const early = takeNumber();
    receiveThread(thread(lines(48, 49, 50), { chat: hidden, more: true }), takeNumber(), "newest");
    receiveVisit(thread(lines(9, 10, 11), { chat: chat({ lastSeq: 50 }), more: true }), early, "around");
    expect(places()).toEqual([null, null]);
  });
});

describe("the reader's own message", () => {
  const own = { ...lines(-3)[0]!, clientId: "a", text: "Hello" };

  it("takes the place of the one on its way, and tells when something before it is missing here", () => {
    receiveThread(thread(lines(1, 2), { chat: chat({ archived: true, lastSeq: 2 }) }), BY_PAGE, "newest");
    publish({ outbox: { one: [{ at: at(3), clientId: "a", text: "Hello" }] } });
    expect(receiveOwn("one", own)).toBe(false);
    expect(known().outbox.one).toEqual([]);
    // Whoever writes has seen what came before, and has the chat back among the others.
    expect(known().chats.one).toMatchObject({ archived: false, last: { text: "Hello", you: true }, lastSeq: 3, readSeq: 3, unread: 0, wroteAt: own.at });
    expect(receiveOwn("one", { ...own, clientId: "b", id: "line 6", seq: 6 })).toBe(true);
  });
});

it("lets go of the oldest lines of a very long chat, and can read them again", () => {
  receiveThread(thread(lines(...Array.from({ length: 300 }, (_, index) => index + 1))), BY_PAGE, "newest");
  letGo("one");
  expect([numbersOf("one").length, numbersOf("one").at(-1), known().threads.one!.more]).toEqual([120, 300, true]);
  // Older ones that were still on their way would leave a hole now.
  receiveThread(thread(lines(171, 172), { chat: chat({ lastSeq: 300 }), more: true }), takeNumber(), "before");
  expect(numbersOf("one")).toHaveLength(120);
  receiveThread(thread(lines(179, 180), { chat: chat({ lastSeq: 300 }), more: true }), takeNumber(), "before");
  expect(numbersOf("one").slice(0, 3)).toEqual([179, 180, 181]);
});

it("leads from an earlier letter of intent to its own version once there is a newer one", () => {
  const letter = (href: string) => ({ href, price: "$1,000,000" });
  receiveThread(thread(lines(1), { letters: { "x:1": letter("/negotiations/x") } }), BY_PAGE, "newest");
  const late = takeNumber();
  receiveThread(thread(lines(2), { letters: { "x:1": letter("/negotiations/x?version=1"), "x:2": letter("/negotiations/x") } }), takeNumber(), "after");
  receiveThread(thread(lines(1), { letters: { "x:1": letter("/negotiations/x") } }), late, "newest");
  expect(known().about.one!.letters["x:1"]!.href).toBe("/negotiations/x?version=1");
});

describe("a message that an admin has hidden", () => {
  const hidden = at(20);
  const before = thread([{ ...lines(1)[0]!, text: "Hidden later" }, ...lines(2)]);
  const after = (more: Partial<Thread> = {}) => thread(lines(1, 2), { at: at(31), chat: chat({ lastSeq: 2, moderatedAt: hidden }), ...more });

  it("disappears, also when the list told of it before the chat did", () => {
    receiveThread(before, BY_PAGE, "newest");
    receiveChats([after().chat], takeNumber(), at(31));
    expect(receiveThread(after({ lines: [] }), takeNumber(), "after")).toBe("newest");
    expect(receiveThread(after(), takeNumber(), "newest")).toBeNull();
    expect(known().threads.one).toMatchObject({ lines: [{ text: "" }, { text: "" }], moderatedAt: hidden });
  });

  it("does not come back with an answer or a page from before", () => {
    receiveThread(before, BY_PAGE, "newest");
    const early = takeNumber();
    receiveThread(after(), takeNumber(), "newest");
    receiveThread(before, early, "newest");
    receiveThread(before, BY_PAGE, "newest");
    expect(known().threads.one!.lines[0]!.text).toBe("");
  });
});

describe("the list", () => {
  const rows = [5, 4, 3].map((minute) => chat({ id: `at ${minute}`, last: { at: at(minute), text: "", you: false } }));
  const cursor = ({ id, last }: Chat) => `${Date.parse(last.at)}_${id}`;

  it("ends where it has been read to, and stays that long when its first page is read again", () => {
    receivePage("all", page(rows.slice(0, 1), cursor(rows[0]!)), BY_PAGE);
    receiveChats([rows[2]!], takeNumber(), at(30));
    expect(rowsOf(known(), "all").map(({ id }) => id)).toEqual(["at 5"]);
    receivePage("all", page(rows.slice(1)), takeNumber(), true);
    receivePage("all", page(rows.slice(0, 1), cursor(rows[0]!)), takeNumber());
    expect(rowsOf(known(), "all").map(({ id }) => id)).toEqual(["at 5", "at 4", "at 3"]);
  });

  it("moves up what is just being sent", () => {
    receivePage("all", page(rows), BY_PAGE);
    expect(rowsOf({ ...known(), outbox: { "at 3": [{ at: at(9), clientId: "", text: "" }] } }, "all")[0]!.id).toBe("at 3");
  });

  it("shows among the unread neither muted nor read ones, but keeps the open one until the reader leaves it", () => {
    receivePage("unread", page([chat({ id: "new" }), chat({ id: "muted", muted: true }), chat({ id: "read", unread: 0 }), chat({ archived: true, id: "away" })]), BY_PAGE);
    expect(rowsOf(known(), "unread").map(({ id }) => id)).toEqual(["new"]);
    expect(rowsOf(known(), "unread", "read").map(({ id }) => id).sort()).toEqual(["new", "read"]);
    expect(rowsOf(known(), "archived").map(({ id }) => id)).toEqual(["away"]);
  });

  it("knows in how many others something new is waiting, once all of them are here", () => {
    const some = [chat({ id: "new" }), chat({ id: "newer" }), chat({ id: "muted", muted: true }), chat({ archived: true, id: "away" }), chat({ id: "read", unread: 0 })];
    receivePage("all", page(some, cursor(rows[0]!)), BY_PAGE);
    expect(newsBeside(known(), "new")).toBeNull();
    receivePage("all", page(rows.map((row) => ({ ...row, unread: 0 }))), takeNumber(), true);
    expect([newsBeside(known(), "new"), newsBeside(known(), "read"), newsBeside(known(), undefined)]).toEqual([1, 2, 2]);
  });
});
