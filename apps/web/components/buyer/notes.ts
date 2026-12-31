"use client";

import { useSyncExternalStore } from "react";
import { loginFor } from "../../lib/login-link";
import { passes } from "../../lib/refusals";
import { currentPerson, onPersonChange } from "../../lib/whose-tab";
import { toast } from "../ui/toast";
import { noteBuyer, noteHome, Refusal } from "./marks";

// What was typed about buyers, or by a buyer about a home, and is not saved yet. It outlives the page it was typed on, and is kept on this computer for
// one person at a time, so that neither the next buyer nor a closed window or a dead connection takes a word with it.

export const MOST = 500;
/** After the last key, and before what did not arrive goes out once more; that takes longer each time. */
const PAUSE = 800;
const AGAIN = 5_000;
const LONGEST = 60_000;
/** What may be over by itself. */
const mayPass = (code: string) => code === "OFFLINE" || passes(code);
const PREFIX = "liber-note:";
/** A note about a buyer goes by the buyer's id, one about a home by this and the id of the invite. */
const HOME = "home/";
export const homeNote = (inviteId: string) => `${HOME}${inviteId}`;
const inviteIn = (id: string) => (id.startsWith(HOME) ? id.slice(HOME.length) : null);
const pageOf = (id: string) => (inviteIn(id) ? `/buyer/invites/${inviteIn(id)}` : `/buyers/${id}`);

type Draft = {
  /** The notes this one grew out of: the one it began with, and what was sent since, whether or not the answer came. */
  known: string[];
  name: string;
  problem?: Refusal;
  sending?: boolean;
  text: string;
  /** Somebody who had left the page was told about the problem. */
  told?: boolean;
};

const drafts = new Map<string, Draft>();
const onScreen = new Set<string>();
/** Notes that another device had changed meanwhile: they hold both texts. */
const joined = new Set<string>();
/** What the server has for homes, and what it had before: a page that was read earlier still says that. For buyers marks.ts knows. */
const homes = new Map<string, { before: string[]; now: string }>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;

/** As the server keeps it, and counted as it counts: an emoji is one character, blank ends do not count. */
export const plain = (text: string) => text.normalize("NFC").replace(/\r\n?/g, "\n").trim();
export const lengthOf = (text: string) => [...plain(text)].length;

/** A note is saved without blank ends and shown with them: whoever stopped after a word goes on behind the space. */
export const inField = (draft: { text: string } | undefined, typed: string | null, note: string) =>
  draft?.text ?? (typed !== null && plain(typed) === note ? typed : note);

const keyOf = (id: string) => `${PREFIX}${currentPerson()}:${id}`;

/** The storage can be full, or switched off. Then a draft lives as long as the page. */
function store(id: string, draft: Draft | null) {
  try {
    if (!draft) localStorage.removeItem(keyOf(id));
    else if (currentPerson()) localStorage.setItem(keyOf(id), JSON.stringify({ known: draft.known, name: draft.name, text: draft.text }));
  } catch { /* See above. */ }
}

function publish() {
  for (const listener of listeners) listener();
}

function put(id: string, draft: Draft | null) {
  if (draft) drafts.set(id, draft); else drafts.delete(id);
  publish();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const draftNow = (id: string) => drafts.get(id);
export const isJoinedNow = (id: string) => joined.has(id);

export function useDraft(id: string) {
  return {
    draft: useSyncExternalStore(subscribe, () => draftNow(id), () => undefined),
    isJoined: useSyncExternalStore(subscribe, () => isJoinedNow(id), () => false),
  };
}

/** The note about a home. `note` is what the page said when it was read. */
export function homeNoteNow(inviteId: string, note: string) {
  const known = homes.get(homeNote(inviteId));
  return known?.before.includes(note) ? known.now : note;
}

export function useHomeNotes() {
  useSyncExternalStore(subscribe, () => [...homes.values()].map(({ now }) => now).join("\n\n"), () => "");
  return homeNoteNow;
}

/** Another key was pressed. `note` is what the server has. */
export function typeNote(id: string, name: string, text: string, note: string) {
  const { known = [note], sending } = drafts.get(id) ?? {};
  put(id, !sending && known.length === 1 && plain(text) === known[0] ? null : { known, name, sending, text });
  if (!drafts.has(id)) store(id, null);
  goOut(PAUSE);
}

function goOut(pause: number) {
  clearTimeout(timer);
  timer = setTimeout(() => saveAll(), pause);
}

/** `back`: somebody may have logged in again beside the page. */
function saveAll({ back = false, leaving = false } = {}) {
  for (const [id, { problem }] of drafts) {
    if (!problem || mayPass(problem.code) || (back && problem.code === "SIGNED_OUT")) void saveNote(id, { leaving });
  }
}

/**
 * One request at a time, except while the page is `leaving`: the server never puts an older text in the place of a newer
 * one, whatever order they arrive in.
 */
export async function saveNote(id: string, { leaving = false } = {}) {
  const draft = drafts.get(id);
  if (!draft) return;
  const text = plain(draft.text);
  if (draft.sending && (!leaving || draft.known.at(-1) === text)) return;
  if (lengthOf(text) > MOST) return store(id, draft);
  // Whatever is sent may arrive without anybody hearing of it. The first one stays, because it is there if none did.
  const known = [...new Set([...draft.known, text])];
  const sent = { ...draft, known: [known[0]!, ...known.slice(1).slice(-4)], sending: true };
  put(id, sent);
  store(id, sent);
  try {
    const inviteId = inviteIn(id);
    arrived(id, await (inviteId ? noteHome(inviteId, text, draft.known) : noteBuyer(id, text, draft.known)));
  } catch (error) {
    failed(id, error instanceof Refusal ? error : new Refusal(navigator.onLine ? "LiberDoor didn't answer." : "You seem to be offline.", "OFFLINE"));
  }
}

/** `theirs`: the note the server has now. */
function arrived(id: string, theirs: string) {
  failures = 0;
  const draft = drafts.get(id);
  if (!draft) return;
  if (inviteIn(id)) homes.set(id, { before: [...new Set([...homes.get(id)?.before ?? [], ...draft.known])], now: theirs });
  const mine = plain(draft.text);
  if (draft.known.includes(theirs)) {
    if (mine === theirs) finish(id); else goOn(id, { known: [theirs], name: draft.name, text: draft.text });
    return;
  }
  // Written elsewhere meanwhile, so nobody has seen both yet.
  const text = mine.includes(theirs) ? draft.text : theirs.includes(mine) ? theirs : `${theirs}\n${draft.text}`;
  if (text !== draft.text) {
    joined.add(id);
    if (!onScreen.has(id)) toast(`Your note about ${draft.name} was also changed somewhere else. Both texts are in it now.`, { href: pageOf(id), label: "See it" }, `note-${id}`);
  }
  if (plain(text) === theirs) finish(id); else goOn(id, { known: [theirs], name: draft.name, text });
}

function finish(id: string) {
  put(id, null);
  store(id, null);
}

function goOn(id: string, draft: Draft) {
  put(id, draft);
  void saveNote(id);
}

function failed(id: string, problem: Refusal) {
  const draft = drafts.get(id);
  if (!draft) return;
  put(id, { ...draft, problem, sending: false });
  if (mayPass(problem.code)) goOut(Math.min(LONGEST, AGAIN * 2 ** failures++));
  if (!onScreen.has(id)) tell(id);
}

/** For somebody who has left the page by now, once for each note. */
function tell(id: string) {
  const draft = drafts.get(id);
  if (!draft || draft.told) return;
  const { name, problem, text } = draft;
  const [about, page] = [`Your note about ${name}`, pageOf(id)];
  if (lengthOf(text) > MOST) toast(`${about} is too long and isn't saved.`, { href: page, label: "Shorten it" }, `note-${id}`);
  else if (!problem) return;
  else if (problem.code === "SIGNED_OUT") toast(`${about} isn't saved yet. ${problem.message}`, { href: loginFor(location.pathname + location.search), label: "Log in" }, `note-${id}`);
  else toast(`${about} isn't saved${mayPass(problem.code) ? " yet" : ""}. ${problem.message}`, undefined, `note-${id}`);
  // Nobody can open this page any more, so there is nothing to come back to.
  if (problem?.code === "NOT_FOUND") finish(id); else put(id, { ...draft, told: true });
}

/** The field is on the screen, until the answer is called. */
export function showNote(id: string) {
  onScreen.add(id);
  return () => {
    onScreen.delete(id);
    // A moment later, because the same field may come right back.
    setTimeout(() => {
      if (onScreen.has(id)) return;
      joined.delete(id);
      const draft = drafts.get(id);
      if (draft && (lengthOf(draft.text) > MOST || (draft.problem && !mayPass(draft.problem.code)))) tell(id);
      else void saveNote(id);
    });
  };
}

let broughtBackFor = "";

/** What this person typed before and never got away goes out now. What somebody else left behind goes. */
export function bringBack() {
  const person = currentPerson();
  if (!person || broughtBackFor === person) return;
  broughtBackFor = person;
  try {
    for (const key of Object.keys(localStorage).filter((one) => one.startsWith(PREFIX))) {
      const [owner, id] = key.slice(PREFIX.length).split(":");
      if (owner !== person || !id) localStorage.removeItem(key);
      else if (!drafts.has(id)) drafts.set(id, JSON.parse(localStorage.getItem(key)!) as Draft);
    }
  } catch { /* Somebody else's data under this name, or no storage: start with nothing. */ }
  publish();
  saveAll();
}

if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", () => saveAll(document.visibilityState === "hidden" ? { leaving: true } : { back: true }));
  window.addEventListener("pagehide", () => saveAll({ leaving: true }));
  for (const moment of ["focus", "online"]) window.addEventListener(moment, () => saveAll({ back: true }));
  onPersonChange(() => {
    for (const kept of [drafts, homes, joined]) kept.clear();
    broughtBackFor = "";
    publish();
    setTimeout(bringBack);
  });
}
