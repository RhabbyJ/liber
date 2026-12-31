import { firstName } from "../../lib/person";
import { WAY_IN } from "../../lib/tour-times";
import { currentPerson, onPersonChange } from "../../lib/whose-tab";
import { toast } from "../ui/toast";
import type { Outgoing } from "./arrange";
import type { Line } from "./chat";
import { isPassing, problemOf, request, RequestError, type Problem } from "./request";
import { changedHere, forgetEverything, known, publish, receiveOwn, subscribe, without } from "./state";
import { during, isGone, leaveLine, pause, readThread } from "./sync";
import { PREFIX } from "./unsent";

// Sending. A message is on the screen before the server knows it, and stays until the server has it: through a lost
// connection, a reload or another page. Drafts and unsent messages are kept on this computer, for one person at a time.

/** The pauses before it is tried again, while LiberDoor is there and this one message does not get through. */
const PAUSES_MS = [1_000, 3_000, 8_000];
/** How often a waiting message sees for itself whether LiberDoor is back, and how long one of another tab may take. */
const LOOK_MS = 15_000;
/** What waited goes out by itself for so long. After that it may be out of date, so the person is asked. */
const YOUNG_MS = 30 * 60_000;
const isYoung = ({ at }: Outgoing, later = 0) => Date.now() + later - Date.parse(at) < YOUNG_MS;
/** Nothing was wrong with the message, it only did not get through. */
const LOST: Problem = { code: "", message: "" };
/** On its way again. When it comes to nothing once more, that is news. */
const anew = (one: Outgoing): Outgoing => ({ ...one, error: undefined, said: false, seen: false });

/**
 * What failed and now goes out by itself: everything until the first message that somebody has to look at. What was written
 * after that one waits with it, because it can be about it. A reason that is over is not given any longer.
 */
function goingOn(list: Outgoing[]): Outgoing[] {
  let waits = false;
  return list.map((one) => {
    if (!one.error) return one;
    waits ||= !isPassing(one.error) || !isYoung(one);
    return waits ? { ...one, error: isPassing(one.error) && known().reach !== "out" ? LOST : one.error } : anew(one);
  });
}

let person = "";
const draftKey = (id: string) => `${PREFIX}${person}:draft:${id}`;
const outgoingKey = (clientId: string) => `${PREFIX}${person}:out:${clientId}`;

/** The storage can be full, or switched off. Then everything still works, until the page is closed. */
function store(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* See above. */ }
}

type Stored = Outgoing & { conversationId: string };
/** What was stored of a message, and in which chat. Nothing is on its way any more once the page that sent it is closed. */
function unpack(value: string): [string, Outgoing] {
  const { conversationId, ...one } = JSON.parse(value) as Stored;
  return [conversationId, { ...one, error: one.error ?? LOST, said: false }];
}
const byTime = (one: Outgoing, other: Outgoing) => one.at.localeCompare(other.at);

const NOTHING: { outbox: Record<string, Outgoing[]>; reach: string } = { outbox: {}, reach: "" };
/** What is stored of the outbox, whoever has changed it. */
let stored = NOTHING;
function keepUp() {
  const { outbox, reach } = known();
  const before = stored;
  stored = { outbox, reach };
  if (outbox !== before.outbox) {
    const now = new Set(Object.values(outbox).flat());
    const kept = new Set([...now].map(({ clientId }) => clientId));
    for (const { clientId } of Object.values(before.outbox).flat()) if (!kept.has(clientId)) store(outgoingKey(clientId), null);
    const stands = new Set(Object.values(before.outbox).flat());
    for (const [conversationId, list] of Object.entries(outbox)) {
      for (const one of list) if (!stands.has(one)) store(outgoingKey(one.clientId), JSON.stringify({ ...one, conversationId } satisfies Stored));
    }
  }
  if (before.reach && !reach) sendEverything();
}

/** What another tab of this browser has sent, deleted or written. */
function follow({ key, newValue, oldValue }: StorageEvent) {
  const [owner, kind, id] = key?.startsWith(PREFIX) ? key.slice(PREFIX.length).split(":") : [];
  if (owner !== person || !id) return;
  if (kind === "out" && newValue === null) {
    const [chat] = Object.entries(known().outbox).find(([, list]) => list.some(({ clientId }) => clientId === id)) ?? [];
    if (!chat) return;
    discard(chat, id);
    void readThread(chat).catch(() => undefined);
  }
  if (kind === "out" && oldValue === null) setTimeout(() => takeIn(id), LOOK_MS);
  if (kind === "draft") {
    const isWriting = typing.has(id);
    // Whoever writes something else here goes on with that.
    if (isWriting && typing.get(id)!.trim() !== (oldValue ?? "").trim()) return;
    const text = newValue ?? "";
    if (isWriting) typing.set(id, text);
    publish({ drafts: text ? { ...known().drafts, [id]: text } : without(known().drafts, id) });
    for (const listener of boxes) listener(id, text);
  }
}

/** Another tab did not get this out and can be closed by now, so this one sends it as well. It arrives once, however often it is sent. */
function takeIn(clientId: string) {
  const value = localStorage.getItem(outgoingKey(clientId));
  if (!value) return;
  const [id, one] = unpack(value);
  const list = known().outbox[id] ?? [];
  if (list.some((other) => other.clientId === clientId)) return;
  change(id, goingOn([...list, one].sort(byTime)));
  void flush(id);
}

let isListening = false;
/** Nothing of whoever was here stays in this tab. What is kept on this computer waits for them, or for `enter` with somebody else. */
function leave() {
  person = "";
  stored = NOTHING;
  typing.clear();
  forgetEverything();
}

/** Brings back what the person of this tab had written on this computer. What somebody else left behind goes. */
export function enter() {
  const viewer = currentPerson();
  if (person === viewer) {
    // Another page: what could not be said on the last one.
    for (const id of Object.keys(known().outbox)) void sayElsewhere(id);
    return;
  }
  if (!isListening) {
    isListening = true;
    subscribe(keepUp);
    window.addEventListener("storage", follow);
    onPersonChange(leave);
  }
  leave();
  person = viewer;
  const drafts: Record<string, string> = {};
  const outbox: Record<string, Outgoing[]> = {};
  try {
    for (const key of Object.keys(localStorage).filter((one) => one.startsWith(PREFIX))) {
      const [owner, kind, id] = key.slice(PREFIX.length).split(":");
      const value = localStorage.getItem(key);
      if (owner !== viewer || !value || !id) store(key, null);
      else if (kind === "draft") drafts[id] = value;
      else if (kind === "out") {
        const [chat, one] = unpack(value);
        outbox[chat] = [...(outbox[chat] ?? []), one];
      }
    }
  } catch { /* Somebody else's data under this name: start with nothing. */ }
  for (const [id, list] of Object.entries(outbox)) outbox[id] = goingOn(list.sort(byTime));
  publish({ drafts, outbox });
  for (const [id, list] of Object.entries(outbox)) {
    // It can have arrived in the moment in which the page was closed.
    if (list.some(({ error }) => error)) void readThread(id).then(() => sayElsewhere(id), () => undefined);
    void flush(id);
  }
}

/** Only Messages shows that something was not sent. Another page says it, once for each time LiberDoor is loaded, until they have seen it there. */
async function sayElsewhere(id: string) {
  const isNews = () => known().outbox[id]?.some(({ error, said, seen }) => error && !said && !seen) && !location.pathname.startsWith("/messages");
  // Whose chat it is only the server knows, as long as Messages was not open here. Without an answer the next page asks again.
  if (isNews() && !known().chats[id] && !isGone(id)) await readThread(id).catch(() => undefined);
  const { [id]: chat } = known().chats;
  if (!chat || !isNews()) return;
  const href = `/messages/${id}`;
  toast(`Your message to ${firstName(chat.person)} wasn't sent.`, { href, label: "Open chat" }, href);
  change(id, known().outbox[id]!.map((one) => (one.error ? { ...one, said: true } : one)));
}

/** What stands in the box, letter by letter. */
const typing = new Map<string, string>();
const boxes = new Set<(id: string, text: string) => void>();
/** For the box to write in: another tab has sent what stands in it, or has gone on writing it. */
export function onOtherBox(listener: (id: string, text: string) => void) {
  boxes.add(listener);
  return () => { boxes.delete(listener); };
}

/**
 * What belongs into the box: what somebody typed there before the page was ready, or what was left here last time. What
 * another tab writes is only shown. Kept from here as well, it would take away the letters typed there meanwhile.
 */
export function wordsFor(id: string, typed: string) {
  const kept = known().drafts[id] ?? "";
  if (typed && typed !== kept) keepDraft(id, typed);
  return typed || kept;
}

/** Takes away what was written and can no longer be sent. */
export function dropDraft(id: string) {
  keepDraft(id, "");
  typing.delete(id);
}

export function keepDraft(id: string, text: string) {
  typing.set(id, text);
  store(draftKey(id), text.trim() ? text : null);
  if (!text.trim() && known().drafts[id]) publish({ drafts: without(known().drafts, id) });
}

/** The person has left the box, so the list shows what is in it. */
export function showDraft(id: string) {
  const text = typing.get(id);
  typing.delete(id);
  if (text?.trim()) publish({ drafts: { ...known().drafts, [id]: text } });
}

/** What was lost before it goes out first, so that everything arrives in the order it was written. */
export function send(id: string, text: string) {
  leaveLine();
  change(id, [...goingOn(known().outbox[id] ?? []), { at: new Date().toISOString(), clientId: crypto.randomUUID(), text }]);
  void flush(id);
}

/** Tries everything again that was not sent in this chat, in the order it was written. */
export function sendAgain(id: string) {
  change(id, (known().outbox[id] ?? []).map(anew));
  void flush(id);
}

/** What was not sent stands in front of them. */
export function sawFailed(id: string) {
  const list = known().outbox[id] ?? [];
  if (list.some(({ error, seen }) => error && !seen)) change(id, list.map((one) => (one.error ? { ...one, seen: true } : one)));
}

/** One message, or everything that was not sent. */
export function discard(id: string, clientId?: string) {
  change(id, (known().outbox[id] ?? []).filter((one) => (clientId ? one.clientId !== clientId : !one.error)));
}

const change = (id: string, list: Outgoing[]) => publish({ outbox: { ...known().outbox, [id]: list } });

const sending = new Set<string>();
/** One after the other, so that they arrive in the order they were written. */
async function flush(id: string) {
  if (sending.has(id)) return;
  sending.add(id);
  try {
    for (;;) {
      const next = known().outbox[id]?.find(({ error }) => !error);
      if (!next) return;
      const error = await deliver(id, next);
      if (!error) continue;
      // What was written after it waits with it. Somebody has to look at it first.
      change(id, (known().outbox[id] ?? []).map((one) => ({ ...one, error: one.error ?? error })));
      void sayElsewhere(id);
    }
  } finally {
    sending.delete(id);
  }
}

/** Sends one message, as often as it takes. Says why it did not work, or nothing. */
async function deliver(id: string, message: Outgoing): Promise<Problem | null> {
  const { clientId, text } = message;
  const isHere = () => known().outbox[id]?.some((one) => one.clientId === clientId) ?? false;
  let failures = 0;
  let isPatient = true;
  while (isHere()) {
    try {
      const { line } = await during(id, () => request<{ line: Line }>(`/api/conversations/${id}/messages`, { body: { body: text, clientMessageId: clientId } }));
      changedHere(id);
      // How to get in also stands on the tour, which only the server puts there.
      if (receiveOwn(id, line) || text.startsWith(WAY_IN)) await readThread(id).catch(() => undefined);
      return null;
    } catch (error) {
      const { passing, retryAfter } = error instanceof RequestError ? error : { passing: true, retryAfter: 0 };
      const isTooMuch = problemOf(error).code === "RATE_LIMITED";
      if (isTooMuch && isPatient && isYoung(message, retryAfter * 1_000)) {
        isPatient = false;
        await pause(retryAfter * 1_000);
        continue;
      }
      // When only the answer got lost, the message is in the chat now. When it was refused, this shows what has
      // changed. And it tells whether LiberDoor is there at all.
      await readThread(id).catch(() => undefined);
      if (!passing || isTooMuch) return isHere() ? problemOf(error) : null;
      if (known().reach === "away") {
        failures = 0;
        if (!(await backAgain(message))) return LOST;
      } else if (failures === PAUSES_MS.length) return isHere() ? LOST : null;
      else await pause(PAUSES_MS[failures++]!);
    }
  }
  return null;
}

/** Waits until LiberDoor answers again, or for a while to see for itself. False when the message is too old by then to go out without asking. */
function backAgain(message: Outgoing) {
  return new Promise<boolean>((done) => {
    const stop = () => {
      clearTimeout(late);
      window.removeEventListener("online", stop);
      forget();
      done(isYoung(message));
    };
    // Without a network there is nothing to see until it is back.
    const late = setTimeout(stop, navigator.onLine ? LOOK_MS : Math.max(0, Date.parse(message.at) + YOUNG_MS - Date.now()));
    window.addEventListener("online", stop);
    const forget = subscribe(() => { if (known().reach !== "away") stop(); });
  });
}

/** LiberDoor is there again. */
function sendEverything() {
  for (const [id, list] of Object.entries(known().outbox)) {
    if (!list.some(({ error }) => error)) continue;
    change(id, goingOn(list));
    void flush(id);
  }
}
