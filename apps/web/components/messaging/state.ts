import { CHAT_TABS, type ChatTab } from "@liber/validators";
import { useSyncExternalStore } from "react";
import type { Tour } from "../../lib/tour-times";
import { lastOf, mergeLines, type Outgoing } from "./arrange";
import type { Chat, ChatPage, ChatRow, Line, Thread } from "./chat";
import type { Problem } from "./request";

/**
 * Everything this browser knows about the person's chats, in one place outside of React: the list, the open chat and the
 * ones opened before show the same facts, and opening one again is instant. sync.ts asks the server, outbox.ts sends.
 * The server renders with nothing in here, so components fall back to what the page brought.
 */
export type ThreadState = {
  /** Where the deal stood when `next` and `reminder` were read. */
  kind: Chat["state"]["kind"];
  /** Without gaps from the first on, except for a moment after sending. */
  lines: Line[];
  /** The last time an admin had hidden something in them when they were read. */
  moderatedAt: string | null;
  /** There are older ones. */
  more: boolean;
  next: Thread["next"];
  reminder: Thread["reminder"];
};
/** The tours and letters that lines are about, by id. */
export type About = { letters: Thread["letters"]; tours: Record<string, Tour> };
export type ListState = {
  loading: boolean;
  /** Everything up to here is known. Null at the end of the list. */
  next: string | null;
  problem: Problem | null;
  ready: boolean;
};
type SearchState = ListState & { found: Pick<ChatRow, "found" | "id">[]; q: string };
export type State = {
  /** By chat, for all its lines: what one of them suggested can be settled by the time somebody looks at it. */
  about: Record<string, About>;
  chats: Record<string, Chat>;
  drafts: Record<string, string>;
  letters: ChatPage["letters"];
  lists: Record<ChatTab, ListState>;
  outbox: Record<string, Outgoing[]>;
  /** Why a chat could not be opened. */
  problems: Record<string, Problem & { gone: boolean }>;
  /** "away" while LiberDoor does not answer, "out" when it no longer takes this browser for the person the page was made for. */
  reach: "" | "away" | "out";
  search: SearchState | null;
  /** The line that a search has found. The reader begins there, as soon as it is `ready`. `key` is another one each time. */
  target: { id: string; key: number; ready: boolean; seq: number } | null;
  threads: Record<string, ThreadState>;
  tours: ChatPage["tours"];
  /** The lines around it, as long as some are missing between them and the newest part. */
  visit: (Pick<ThreadState, "lines" | "moderatedAt" | "more"> & { id: string }) | null;
};

export const EMPTY_LIST: ListState = { loading: false, next: null, problem: null, ready: false };
const EMPTY: State = {
  about: {}, chats: {}, drafts: {}, letters: undefined, lists: Object.fromEntries(CHAT_TABS.map(({ value }) => [value, EMPTY_LIST])) as State["lists"], outbox: {},
  problems: {}, reach: "", search: null, target: null, threads: {}, tours: undefined, visit: null,
};

let state = EMPTY;
const listeners = new Set<() => void>();
export const known = () => state;

export function publish(change: Partial<State>) {
  state = { ...state, ...change };
  for (const listener of [...listeners]) listener();
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** `read` has to give back a part of the state, not a new object. */
export function useMessages<T>(read: (state: State) => T): T {
  return useSyncExternalStore(subscribe, () => read(state), () => read(EMPTY));
}

export function setReach(reach: State["reach"]) {
  if (reach !== state.reach) publish({ reach });
}

/** For another person in the same tab. */
export function forgetEverything() {
  answered.clear();
  seen.clear();
  publish(EMPTY);
}

// Answers can overtake each other. Whoever asks takes a number first; an answer that was asked for before the last one
// that was used, or before a change made here, is too old to say how a chat stands. What a page brought along has no
// number: it counts when the server read it later than the last answer.
let numbers = 0;
const answered = new Map<string, { asked: number; at: string }>();
export const takeNumber = () => (numbers += 1);
export const BY_PAGE = 0;
/** Something about this chat was changed from here just now. */
export const changedHere = (id: string) => { answered.set(id, { asked: takeNumber(), at: answered.get(id)?.at ?? "" }); };
function isOld(id: string, asked: number, at: string) {
  const last = answered.get(id);
  return last !== undefined && (asked === BY_PAGE ? at <= last.at : asked < last.asked);
}

/**
 * The last line that has been on this screen, and since when the server knows of it. Answers from before that moment are
 * behind. Later ones are right, also when they say less: the chat was marked as unread in another window.
 */
const seen = new Map<string, { seq: number; told?: string }>();

export function receiveChats(chats: Chat[], asked: number, at: string) {
  const current = chats.filter(({ id }) => !isOld(id, asked, at));
  for (const { id } of current) answered.set(id, { asked: asked || takeNumber(), at });
  if (current.length) publish({ chats: { ...state.chats, ...Object.fromEntries(current.map((chat) => [chat.id, withSeen(chat, at)])) } });
}

/** Changes what is known about one chat, without asking the server. */
export function changeKnown(id: string, change: Partial<Chat>) {
  const chat = state.chats[id];
  if (chat) publish({ chats: { ...state.chats, [id]: { ...chat, ...change } } });
}

function withSeen(chat: Chat, at: string): Chat {
  const { seq = 0, told } = seen.get(chat.id) ?? {};
  if (told && at >= told) seen.delete(chat.id);
  else if (seq > chat.readSeq) return { ...chat, readSeq: seq, unread: newsAfter(chat, seq) };
  return chat;
}

/** What is unread in it after this line, counted as the server does: see `unread` in chat.ts. */
function newsAfter({ answered, id, newsSeq, unread }: Chat, after: number) {
  if (!answered) return 0;
  const lines = state.threads[id]?.lines ?? [];
  // While some of them are missing here, only the server's count can tell.
  if ((lines[0]?.seq ?? Infinity) > after + 1 || endOf(lines) < newsSeq) return Math.min(unread, Math.max(0, newsSeq - after));
  const theirs = lines.filter(({ by, seq }) => by === "them" && seq > after);
  return theirs.filter(({ event }) => !event).length || Math.min(theirs.length, 1);
}

/** Everything up to this line has been on the screen. True when something of the other person's was new among it. */
export function markSeen(id: string, seq: number) {
  const chat = state.chats[id];
  if (!chat) return false;
  // A line can be here a moment before its row knows of it.
  const newest = Math.max(chat.newsSeq, lastOf(state.threads[id]?.lines ?? [], ({ by }) => by === "them")?.seq ?? 0);
  const upTo = Math.min(seq, newest);
  if (upTo <= chat.readSeq) return false;
  seen.set(id, { seq: upTo });
  publish({ chats: { ...state.chats, [id]: { ...chat, readSeq: upTo, unread: newsAfter(chat, upTo) } } });
  return true;
}

/** Since this time the server knows that everything up to this line has been seen. */
export function toldSeen(id: string, seq: number, at: string) {
  const mine = seen.get(id);
  if (mine && mine.seq <= seq) seen.set(id, { ...mine, told: at });
}

/** As if the other person's newest line had just come. Gives back what changes with that. */
export function forgetSeen(id: string): Partial<Chat> {
  seen.delete(id);
  return { readSeq: state.chats[id]!.newsSeq - 1, unread: 1 };
}

export type Part = "after" | "before" | "newest";

export const aboutIn = ({ letters, tours }: Pick<Thread, "letters" | "tours">): About => ({ letters, tours: Object.fromEntries(tours.map((tour) => [tour.id, tour])) });
/** What was read last counts, whichever lines it came with. */
function withAbout(answer: Thread, old: boolean): State["about"] {
  const { id } = answer.chat;
  const [older, newer] = old ? [aboutIn(answer), state.about[id]] : [state.about[id], aboutIn(answer)];
  return { ...state.about, [id]: { letters: { ...older?.letters, ...newer?.letters }, tours: { ...older?.tours, ...newer?.tours } } };
}

/**
 * Adds a part of a chat to what is known. Answers what has to be read next: what comes after it, or the newest part again
 * when an admin has hidden something in the lines that are here, or nothing.
 */
export function receiveThread(answer: Thread, asked: number, part: Part): Part | null {
  const { at, chat, lines, more, next, reminder } = answer;
  const { id } = chat;
  const before = state.threads[id];
  const moderated = before !== undefined && before.moderatedAt !== chat.moderatedAt;
  const old = isOld(id, asked, at);
  // It still says what has been hidden since.
  if (moderated && old) return null;
  // The oldest were let go while these were on their way. Between the two parts lines would be missing.
  if (part === "before" && before && endOf(lines) + 1 < (before.lines[0]?.seq ?? 0)) return null;
  // Far behind after a long time away: start from the newest again instead of keeping a hole.
  const start = !before || (part === "newest" && (moderated || before.lines.length === 0 || (lines[0]?.seq ?? 0) > endOf(before.lines) + 1));
  const all = start ? lines : old ? mergeLines(lines, before.lines) : mergeLines(before.lines, lines);
  const arrived = new Set(lines.flatMap(({ clientId }) => clientId ?? []));
  const waiting = state.outbox[id]?.filter(({ clientId }) => !arrived.has(clientId));
  publish({
    about: withAbout(answer, old),
    outbox: waiting && waiting.length < state.outbox[id]!.length ? { ...state.outbox, [id]: waiting } : state.outbox,
    problems: without(state.problems, id),
    threads: {
      ...state.threads,
      [id]: {
        lines: all,
        moderatedAt: start ? chat.moderatedAt : before.moderatedAt,
        more: start || part === "before" || (part === "newest" && lines[0]!.seq < before.lines[0]!.seq) ? more : before.more,
        ...(old && before ? { kind: before.kind, next: before.next, reminder: before.reminder } : { kind: chat.state.kind, next, reminder }),
      },
    },
  });
  receiveChats([chat], asked, at);
  joinVisit(id);
  if (moderated && part !== "newest") return "newest";
  return part === "after" && more ? "after" : null;
}

/** Lines around the one that was found, or beside those that are around it already. */
export function receiveVisit(answer: Thread, asked: number, part: "after" | "around" | "before") {
  const { at, chat, lines, more } = answer;
  const { target, visit } = state;
  const before = part === "around" ? null : visit;
  // The reader has gone on to something else, which can be another line of the same chat.
  if (target?.id !== chat.id || asked < target.key || (part !== "around" && before?.id !== chat.id)) return;
  publish({
    about: withAbout(answer, isOld(chat.id, asked, at)),
    target: { ...target, ready: true },
    visit: {
      id: chat.id, lines: mergeLines(before?.lines ?? [], lines), moderatedAt: before ? before.moderatedAt : chat.moderatedAt, more: part === "after" ? before!.more : more,
    },
  });
  receiveChats([chat], asked, at);
  joinVisit(chat.id);
}

/** Once nothing is missing any more between the two parts, they are one. */
function joinVisit(id: string) {
  const { chats: { [id]: chat }, threads: { [id]: thread }, visit } = state;
  if (visit?.id !== id) return;
  // An admin has hidden something since these lines were read. The chat goes on at its end, where everything is read anew.
  if (visit.moderatedAt !== chat?.moderatedAt) return publish({ target: null, visit: null });
  if (!thread || endOf(visit.lines) + 1 < (thread.lines[0]?.seq ?? Infinity)) return;
  const isOlder = (visit.lines[0]?.seq ?? Infinity) < thread.lines[0]!.seq;
  publish({
    threads: { ...state.threads, [id]: { ...thread, lines: mergeLines(visit.lines, thread.lines), more: isOlder ? visit.more : thread.more } },
    visit: null,
  });
}

/** A chat gets slow with thousands of lines on the page. Whoever is back at the end does not need the oldest any more. */
const [MOST_LINES, KEPT_LINES] = [240, 120];
export function letGo(id: string) {
  const thread = state.threads[id];
  if (!thread || thread.lines.length <= MOST_LINES) return;
  publish({ target: null, threads: { ...state.threads, [id]: { ...thread, lines: thread.lines.slice(-KEPT_LINES), more: true } } });
}

/** The line after which nothing is missing yet. */
export function endOf(lines: Line[]) {
  let end = lines[0]?.seq ?? 0;
  for (const { seq } of lines) if (seq === end + 1) end = seq;
  return end;
}

/** The reader's own message, as the server stored it. True when lines before it are missing here. */
export function receiveOwn(id: string, line: Line) {
  const thread = state.threads[id];
  const chat = state.chats[id];
  const lines = thread ? mergeLines(thread.lines, [line]) : [];
  // Whoever writes in a chat has seen it and wants it back, as the server has it too.
  const now = { archived: false, last: { at: line.at, text: line.text, you: true }, lastSeq: line.seq, readSeq: line.seq, unread: 0, wroteAt: line.at };
  publish({
    chats: chat && line.seq > chat.lastSeq ? { ...state.chats, [id]: { ...chat, ...now } } : state.chats,
    outbox: { ...state.outbox, [id]: (state.outbox[id] ?? []).filter(({ clientId }) => clientId !== line.clientId) },
    threads: thread ? { ...state.threads, [id]: { ...thread, lines } } : state.threads,
  });
  return !thread || endOf(lines) < line.seq;
}

/**
 * A page of one tab. When the first one is read again, the rows below it stay, unless some between them are missing now.
 * Answers which chats stand among its rows here, but are not on it: they have changed, and nobody has said so.
 */
export function receivePage(tab: ChatTab, page: ChatPage, asked: number, more = false) {
  const list = state.lists[tab];
  const goesOn = list.ready && !more && page.rows.some(({ id, lastSeq }) => state.chats[id]?.lastSeq === lastSeq);
  const next = goesOn ? deeper(list.next, page.next) : page.next;
  receiveChats(page.rows, asked, page.at);
  publish({
    letters: page.letters ?? state.letters, lists: { ...state.lists, [tab]: { loading: false, next, problem: null, ready: true } }, tours: page.tours ?? state.tours,
  });
  if (more) return [];
  const here = new Set(page.rows.map(({ id }) => id));
  const end = page.next ? placeOf(page.next) : null;
  return rowsOf(state, tab).filter(({ id, last }) => !here.has(id) && (!end || compare({ at: Date.parse(last.at), id }, end) <= 0)).map(({ id }) => id);
}

export function changeList(tab: ChatTab, change: Partial<ListState>) {
  publish({ lists: { ...state.lists, [tab]: { ...state.lists[tab], ...change } } });
}

type Place = { at: number; id: string };
const placeOf = (cursor: string): Place => ({ at: Number(cursor.split("_")[0]), id: cursor.split("_")[1]! });
/** Newest first, like the server's list. */
const compare = (one: Place, other: Place) => other.at - one.at || (one.id < other.id ? 1 : one.id > other.id ? -1 : 0);
const deeper = (one: string | null, other: string | null) => (one === null || other === null ? null : compare(placeOf(one), placeOf(other)) > 0 ? one : other);

/** Something new in it calls for attention. The same rule as `hasNews` in server/messaging/unread.ts. */
const hasNews = ({ archived, muted, unread }: Chat) => unread > 0 && !muted && !archived;
/** In how many chats besides this one something new is waiting. Null while only the newest ones are known here. */
export function newsBeside({ chats, lists }: Pick<State, "chats" | "lists">, id: string | undefined) {
  return lists.all.next ? null : Object.values(chats).filter((chat) => chat.id !== id && hasNews(chat)).length;
}

/** The rows of a tab, newest first. `stays` keeps its row among the unread ones although it was read. */
export function rowsOf({ chats, lists, outbox }: Pick<State, "chats" | "lists" | "outbox">, tab: ChatTab, stays?: string) {
  const { next } = lists[tab];
  const end = next ? placeOf(next) : null;
  const place = (chat: Chat): Place => ({ at: Math.max(Date.parse(chat.last.at), Date.parse(outbox[chat.id]?.at(-1)?.at ?? "") || 0), id: chat.id });
  return Object.values(chats)
    .filter((chat) => (tab === "archived") === chat.archived && (tab !== "unread" || hasNews(chat) || chat.id === stays))
    .map((chat) => ({ chat, place: place(chat) }))
    .filter((row) => !end || compare(row.place, end) <= 0)
    .sort((one, other) => compare(one.place, other.place))
    .map(({ chat }) => chat);
}

export function without<T>(record: Record<string, T>, key: string) {
  return key in record ? Object.fromEntries(Object.entries(record).filter(([other]) => other !== key)) : record;
}
