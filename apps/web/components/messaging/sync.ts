import { CHAT_ROWS_MAX, type ChatTab } from "@liber/validators";
import { liveConnected, onLiveHint, refreshLive } from "../../lib/live";
import type { Brought, Chat, ChatPage, Thread } from "./chat";
import { createRecoveryPolling } from "./recovery-polling";
import { problemOf, request, RequestError, type Problem } from "./request";
import {
  BY_PAGE, changedHere, changeKnown, changeList, EMPTY_LIST, endOf, forgetSeen, known, markSeen, publish, receiveChats, receivePage, receiveThread, receiveVisit, rowsOf,
  takeNumber, toldSeen, type Part,
} from "./state";

// When the browser asks the server. With the live connection it asks because something happened, and twice a minute in
// case a hint got lost: what happens while the live service reconnects to the database is never announced, and nobody
// is told. Without it every ten seconds.
const POLL_MS = 10_000;
const CONNECTED_POLL_MS = 30_000;
const HINTS_MS = 50;

/** Runs one read of a kind at a time. Asked again meanwhile, it runs once more afterwards, because the answer on its way may be too old. The last one tells whether it worked. */
const reading = new Map<string, Promise<void>>();
const again = new Set<string>();
function once(key: string, read: () => Promise<void>): Promise<void> {
  const running = reading.get(key);
  if (running) {
    again.add(key);
    return running;
  }
  const work = read().then(() => null, (error: unknown) => ({ error })).then((failed) => {
    reading.delete(key);
    if (again.delete(key)) return once(key, read);
    if (failed) throw failed.error;
  });
  reading.set(key, work);
  return work;
}

const pathTo = (id: string) => `/api/conversations/${id}`;

/** What is new in a chat, or its newest part when nothing of it is known yet. */
export const readThread = (id: string): Promise<void> => once(id, async () => {
  const lines = known().threads[id]?.lines;
  await readPart(id, lines ? "after" : "newest", lines ? `?after=${endOf(lines)}` : "");
});

async function readPart(id: string, part: Part, query: string): Promise<void> {
  const asked = takeNumber();
  try {
    const next = receiveThread(await request<Thread>(pathTo(id) + query), asked, part);
    if (next === "newest") await readPart(id, next, "");
    else if (next) again.add(id);
  } catch (error) {
    const gone = error instanceof RequestError && error.status === 404;
    if (gone || !known().threads[id]) publish({ problems: { ...known().problems, [id]: { ...problemOf(error), gone } } });
    throw error;
  }
}

/** Goes back in time. False when that did not work. */
export async function readOlder(id: string) {
  const { threads: { [id]: thread }, visit } = known();
  if (visit?.id === id) return readVisit(id, "before", visit.lines[0]!.seq);
  const first = thread?.lines[0]?.seq;
  if (!first || first === 1) return true;
  return once(`${id} before ${first}`, () => readPart(id, "before", `?before=${first}`)).then(() => true, () => false);
}

/** Goes on from the lines around a found one towards the newest. False when that did not work. */
export async function readNewer(id: string) {
  const { visit } = known();
  return visit?.id !== id || readVisit(id, "after", endOf(visit.lines));
}

const readVisit = (id: string, part: "after" | "around" | "before", seq: number) => once(`visit ${id} ${part} ${seq}`, async () => {
  const asked = takeNumber();
  receiveVisit(await request<Thread>(`${pathTo(id)}?${part}=${seq}`), asked, part);
}).then(() => true, () => false);

/** Opens a chat at a line that a search has found. False when it could not be read: then it opens at its end. */
export async function showLine(id: string, seq: number) {
  const lines = known().threads[id]?.lines;
  const ready = Boolean(lines?.length && lines[0]!.seq <= seq && seq <= endOf(lines));
  const target = { id, key: takeNumber(), ready, seq };
  publish({ target, visit: null });
  if (ready || await readVisit(id, "around", seq)) return true;
  if (known().target?.key === target.key) publish({ target: null });
  return false;
}

/** The newest part again, wherever a search has led. */
export function leaveLine() {
  if (known().target) publish({ target: null, visit: null });
}

/** How some chats stand, without their lines. */
const readRows = (ids: string[]) => once(`rows ${ids.join()}`, async () => {
  const asked = takeNumber();
  const { at, rows } = await request<Pick<ChatPage, "at" | "rows">>(`/api/conversations?ids=${ids.join()}`);
  receiveChats(rows, asked, at);
  const gone = ids.filter((id) => !rows.some((row) => row.id === id));
  if (gone.length) publish({ chats: Object.fromEntries(Object.entries(known().chats).filter(([id]) => !gone.includes(id))) });
});

/** The first page of a tab, or the one after what is there. */
export const readList = (tab: ChatTab, more = false): Promise<void> => once(`list ${tab}${more ? " more" : ""}`, async () => {
  const { next, ready } = known().lists[tab];
  if (more && (!ready || !next)) return;
  const asked = takeNumber();
  if (more || !ready) changeList(tab, { loading: true, problem: null });
  try {
    const page = await request<ChatPage>(`/api/conversations?${new URLSearchParams({ tab, ...(more ? { after: next! } : {}) })}`);
    const changed = receivePage(tab, page, asked, more).slice(0, CHAT_ROWS_MAX);
    if (changed.length) await readRows(changed).catch(() => undefined);
  } catch (error) {
    if (more || !ready) changeList(tab, { loading: false, problem: problemOf(error) });
    throw error;
  }
});

let looking: AbortController | null = null;
/** Looks for people, homes and words in all chats. Empty ends the search. With `more` it goes on after what these words have found so far. */
export async function search(q: string, more = false) {
  looking?.abort();
  if (!q) return publish({ search: null });
  const before = known().search;
  const next = more ? before?.next ?? null : null;
  // What was found for "map" stays until the answer for "maple" is there.
  publish({ search: { ...(before ?? { ...EMPTY_LIST, found: [] }), loading: true, next, problem: null, q } });
  const leaving = looking = new AbortController();
  const asked = takeNumber();
  try {
    const page = await request<ChatPage>(`/api/conversations?${new URLSearchParams({ q, ...(next ? { after: next } : {}) })}`, { signal: leaving.signal });
    receiveChats(page.rows, asked, page.at);
    const found = page.rows.map((row) => ({ found: row.found, id: row.id }));
    publish({ search: { found: next ? [...before!.found, ...found] : found, loading: false, next: page.next, problem: null, q, ready: true } });
  } catch (error) {
    if (!leaving.signal.aborted) publish({ search: { ...known().search!, loading: false, problem: problemOf(error) } });
  }
}

/** Whether Messages is on the screen. Elsewhere nothing here is kept current, it is read again when somebody comes back. */
let shown = 0;
/** What this browser has open right now. */
let open: string | undefined;
/** Open, but marked as unread. What is on the screen until it is gone does not count as seen again. */
let leaving: string | undefined;
let tab: ChatTab = "all";
export function showTab(next: ChatTab) {
  tab = next;
  void readList(next).catch(() => undefined);
}

/** Somebody else's, or none at all. That does not change while the page is open. */
export const isGone = (id: string) => known().problems[id]?.gone ?? false;

/**
 * Whether the row tells of more than what is here: of new lines, of something an admin has hidden in them, or of an invite
 * that has run out. That leaves a line only minutes later, but what can be done next is known at once.
 */
function isBehind(id: string) {
  const { chats: { [id]: chat }, threads: { [id]: thread } } = known();
  return !chat || !thread || chat.lastSeq > endOf(thread.lines) || chat.moderatedAt !== thread.moderatedAt || chat.state.kind !== thread.kind;
}

/** Shows what is known at once and asks for the rest. `fresh` when the page has just brought it: then only what has come since is missing. */
export function openThread(id: string | undefined, fresh = false) {
  open = id;
  leaving = undefined;
  // The line a search has found is in another chat.
  if (id && known().target && known().target?.id !== id) leaveLine();
  if (id && !isGone(id) && (!fresh || isBehind(id))) void readThread(id).catch(() => undefined);
}

const whole = new WeakMap<Promise<Brought>, Promise<Brought>>();
/** What a page brings: nothing when it breaks off on its way. React asks for it again and again, and needs the same promise each time. */
export function broughtBy(first: Promise<Brought>) {
  const page = whole.get(first) ?? new Promise<Brought>((done) => { void first.then(done, () => done(undefined)); });
  whole.set(first, page);
  return page;
}

/** What a page brought counts once. After that the store knows more. */
const used = new WeakSet<Promise<Brought>>();

/** Opens a chat with what its page brings, and answers how to leave it. */
export function openWith(id: string, first?: Promise<Brought>) {
  let left = false;
  const arrive = (page: Brought) => {
    if (left) return;
    if (page) receiveThread(page, BY_PAGE, "newest");
    if (page === null) publish({ problems: { ...known().problems, [id]: { code: "", gone: true, message: "" } } });
    openThread(id, page !== undefined);
  };
  if (!first || used.has(first)) arrive(undefined);
  else void broughtBy(first).then((page) => { used.add(first); arrive(page); });
  return () => { left = true; openThread(undefined); };
}

/** Has a chat ready before it is opened: the pointer is on its row. */
export function warm(id: string) {
  if (!known().threads[id]) void readThread(id).catch(() => undefined);
}

/** Everything that can have happened unnoticed. The rows tell whether the open chat has more than is on the screen. */
async function catchUp() {
  for (const id of untold) void tellSeen(id);
  await readList(tab);
  const { search: found } = known();
  if (found?.problem) void search(found.q, found.next !== null);
  if (!open || isGone(open)) return;
  const inList = rowsOf(known(), tab).some(({ id }) => id === open);
  if (!inList || isBehind(open)) await readThread(open);
}

/** What is under way from here, by chat. */
const changing = new Map<string, Promise<unknown>>();
/** Every change is announced to both people, so also to the browser it came from, and mostly before its own answer is there. */
export function during<T>(id: string, work: () => Promise<T>): Promise<T> {
  const change = work();
  const all = Promise.allSettled([changing.get(id), change]);
  changing.set(id, all);
  void all.then(() => { if (changing.get(id) === all) changing.delete(id); });
  return change;
}
/** So long a hint waits for that answer, which may have told everything already. */
const ANSWER_MS = 1_500;
export const pause = (ms: number) => new Promise<void>((go) => { setTimeout(go, ms); });

/** What was announced, by chat: the line it is about. Infinity when only reading can tell. */
type News = { line: number; mark: number | null };
const due = new Map<string, News>();

/** Something happened in this chat. Several hints about one event arrive together. */
async function lookAgain(id: string, kind: string, seq?: number) {
  const waiting = due.get(id);
  const news = waiting ?? { line: 0, mark: null };
  if (kind === "read") news.mark = seq ?? Infinity;
  else news.line = Math.max(news.line, seq ?? Infinity);
  if (waiting) return;
  due.set(id, news);
  await pause(HINTS_MS);
  await Promise.race([changing.get(id), pause(ANSWER_MS)]);
  due.delete(id);
  const { chats: { [id]: chat }, threads: { [id]: thread } } = known();
  if (news.line > (thread ? endOf(thread.lines) : chat?.lastSeq ?? 0)) await readChanged(id);
  // Read, muted or archived in another window. That changes nothing about the lines.
  else if (news.mark !== null && news.mark !== chat?.readSeq) await readRows([id]);
}

/** Reads a chat again. When a tour came, changed or went, the list follows: how many there are is said above it. */
async function readChanged(id: string) {
  const tours = () => known().chats[id]?.tours.map((tour) => tour.id + tour.status).join();
  const before = tours();
  await (id === open || known().threads[id] ? readThread(id) : readRows([id]));
  if (tours() !== before) void readList(tab).catch(() => undefined);
}

/** A form has changed something in this chat. */
export const afterForm = (id: string) => readThread(id).catch(() => undefined);

const marking = new Map<string, ReturnType<typeof setTimeout>>();
/** Everything up to this line has been on the screen, in front of somebody. */
export function sawUpTo(id: string, seq: number) {
  if (id === leaving || !markSeen(id, seq)) return;
  clearTimeout(marking.get(id));
  // A short pause, because several lines often come into view one after the other.
  marking.set(id, setTimeout(() => void tellSeen(id), 300));
}

/** What was seen while the server could not be reached. It is told with the next look, so no count stays behind. */
const untold = new Set<string>();
async function tellSeen(id: string) {
  marking.delete(id);
  untold.delete(id);
  const seq = known().chats[id]?.readSeq;
  if (!seq) return;
  try {
    const { at } = await during(id, () => request<{ at: string }>(`${pathTo(id)}/read`, { body: { seq } }));
    toldSeen(id, seq, at);
    if (!liveConnected()) refreshLive();
  } catch (error) {
    if (error instanceof RequestError && error.passing) untold.add(id);
  }
}

/** What somebody changes about a chat only for themselves. */
export type ChatChange = { archived: boolean } | { muted: boolean } | { unread: true };
/** Shows it at once, and takes it back when the server refuses. Says why it did not work, or nothing. */
export async function changeChat(id: string, change: ChatChange): Promise<Problem | null> {
  const before = known().chats[id];
  if (!before) return null;
  if ("unread" in change) {
    clearTimeout(marking.get(id));
    untold.delete(id);
    if (id === open) leaving = id;
  }
  const show = () => {
    const next: Partial<Chat> = "unread" in change ? forgetSeen(id) : change;
    changedHere(id);
    changeKnown(id, next);
    return Object.keys(next);
  };
  const changed = show();
  // What went out before this must not arrive after it: a message brings a chat back from the archive, there and here.
  const earlier = changing.get(id);
  try {
    await during(id, async () => {
      if (earlier) {
        await earlier;
        show();
      }
      await request(pathTo(id), { body: change, method: "PATCH" });
    });
    changedHere(id);
    if (!liveConnected()) refreshLive();
    return null;
  } catch (error) {
    changedHere(id);
    changeKnown(id, Object.fromEntries(changed.map((name) => [name, before[name as keyof Chat]])));
    return problemOf(error);
  }
}

export type TourChange = { answer: "cancel" | "decline" } | { answer: "confirm"; at: string };
/** Answers a tour. In Messages it then shows how things stand, whatever came of it. Says why it did not work, or nothing. */
export const answerTour = (id: string, tourId: string, change: TourChange): Promise<Problem | null> => during(id, async () => {
  const problem = await request(`${pathTo(id)}/tours/${tourId}`, { body: change }).then(() => null, problemOf);
  if (shown) await readChanged(id).catch(() => undefined);
  return problem;
});

type TourTimes = { clientActionId: string; minutes: number; note: string; times: string[] };
/** Suggests times for a tour. Throws when they are refused. */
export const proposeTour = (id: string, times: TourTimes) => during(id, async () => {
  try {
    await request(`${pathTo(id)}/tours`, { body: times });
    leaveLine();
  } finally {
    if (shown) await readChanged(id).catch(() => undefined);
  }
});

/** Grows with every line that anybody adds to a chat known here. */
const linesKnown = () => Object.values(known().chats).reduce((sum, { lastSeq }) => sum + lastSeq, 0);

/** Keeps everything current while Messages is on the screen. Returns how to stop. */
export function keepCurrent() {
  shown += 1;
  tab = "all";
  const polling = createRecoveryPolling({
    canRefresh: () => document.visibilityState === "visible" && navigator.onLine,
    intervalMs: () => (liveConnected() ? CONNECTED_POLL_MS : POLL_MS),
    refresh: async () => {
      const before = linesKnown();
      await catchUp();
      // Nobody has announced it, so the counts in the frame are behind as well.
      if (linesKnown() > before) refreshLive();
      return true;
    },
  });
  const stopHints = onLiveHint(({ conversationId, kind, seq }) => {
    if (kind === "connected" || kind === "missed") polling.recover();
    else if (kind === "lost") polling.replan();
    else if (conversationId && ["loi", "message", "read"].includes(kind)) {
      void lookAgain(conversationId, kind, seq).catch(() => undefined);
      // How many letters go on is said above the list.
      if (kind === "loi") void readList(tab).catch(() => undefined);
    }
  });
  const onVisible = () => { if (document.visibilityState === "visible") polling.recover(); };
  document.addEventListener("visibilitychange", onVisible);
  // What could not be read without a network is asked for again, before anybody has to do it.
  window.addEventListener("online", polling.recover);
  return () => {
    shown -= 1;
    leaveLine();
    polling.dispose();
    stopHints();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", polling.recover);
  };
}
