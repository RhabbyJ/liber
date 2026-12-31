"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { currentPerson, onPersonChange, PERSON_HEADER, tabChannel } from "../../lib/whose-tab";
import type { ChangedMarks, Mark, MarkChange, Marks } from "../../server/search/marks";
import { dropToast, toast, toastRefusal } from "../ui/toast";
import { isNews } from "./words";

/**
 * What this person did with buyers since the page was loaded. Every heart, card and list reads it here, so they agree at
 * once, also with other open tabs. An older answer of the server never wins over a press. A newer one does: the same
 * person may have gone on with another device.
 *
 *   const { note, saved, viewedAt } = useMarks(card.id, card);     // the card's own marks, corrected
 *   const isAway = useAway();                                      // isAway(card.id, card.changedAt): leave them out of a list
 *   markBuyer({ id, name, saved }, "HIDDEN");                      // at once, with "Cora hidden" and Undo
 */
export type Since = Partial<Marks> & {
  /** Pressed, and the server does not have it yet. */
  sending?: boolean;
};

const NOTHING: ReadonlyMap<string, Since> = new Map();
const NOBODY: ReadonlySet<string> = new Set();
/** By buyer: the newest answer of the server, and the press that is on its way. */
const answers = new Map<string, Marks>();
const presses = new Map<string, Press>();
/** Both together, for the components. */
let since = NOTHING;
let blocked = NOBODY;
let hidden = NOBODY;
/**
 * When the server last began or stopped to leave somebody out of the results, by the clock of this browser. What it counted
 * before is out of date, also on a page that Back brings again.
 */
let recounted = 0;
const listeners = new Set<() => void>();

/** What other open tabs are told. One that still belongs to somebody else does not listen. */
type News = { by: string; recounted: number } & ({ blocked: string | null } | { id: string; marks: Marks });
const tabs = typeof window === "undefined" ? undefined : tabChannel("liber-marks");
tabs?.addEventListener("message", ({ data }: MessageEvent<News>) => {
  if (data.by !== currentPerson()) return;
  recounted = Math.max(recounted, data.recounted ?? 0); // none from a tab with an older LiberDoor
  if ("marks" in data) learn(data.id, data.marks); else keepBlocked(data.blocked);
});

const marksFor = (mark: Mark) => ({ hidden: mark === "HIDDEN", saved: mark === "SAVED" });

function show(id: string) {
  const press = presses.get(id);
  since = new Map(since).set(id, { ...answers.get(id), ...(press ? marksFor(press.wanted) : {}), sending: Boolean(press) });
  publish();
}

function publish() {
  hidden = new Set([...blocked, ...[...since].filter(([, marks]) => marks.hidden).map(([id]) => id)]);
  for (const listener of listeners) listener();
}

/** Of two answers the later one counts, whatever order they come in. */
function keep(id: string, marks: Marks) {
  if ((marks.changedAt ?? "") >= (answers.get(id)?.changedAt ?? "")) answers.set(id, marks);
}

function learn(id: string, marks: Marks) {
  const known = answers.get(id);
  keep(id, marks);
  const { hidden: isHidden, saved } = answers.get(id)!;
  // Somebody has gone on elsewhere: the undo of this tab would take that back.
  if (known && (known.hidden !== isHidden || known.saved !== saved)) dropToast(id);
  show(id);
}

function keepBlocked(id: string | null) {
  blocked = id ? new Set([...blocked, id]) : NOBODY;
  publish();
}

onPersonChange(() => {
  for (const kept of [answers, presses, visits]) kept.clear();
  [since, blocked] = [NOTHING, NOBODY];
  publish();
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const sinceNow = (id: string) => since.get(id);
export const recountedAt = () => recounted;
export const useRecounted = () => useSyncExternalStore(subscribe, recountedAt, () => 0);

/** The marks as the server knew them when it made the page, with what was done since, here or elsewhere. */
export function withSince<T extends Partial<Marks>>(fromServer: T, done: Since | undefined): T {
  if (!done) return fromServer;
  const isNewer = (done.changedAt ?? "") > (fromServer.changedAt ?? "");
  return {
    ...fromServer,
    ...(isNewer ? { changedAt: done.changedAt, note: done.note, viewedAt: done.viewedAt } : {}),
    ...(isNewer || done.sending ? { hidden: done.hidden, saved: done.saved } : {}),
  };
}

export function useMarks<T extends Partial<Marks>>(id: string, fromServer: T): T {
  return withSince(fromServer, useSyncExternalStore(subscribe, () => sinceNow(id), () => undefined));
}

/** A press can have been on its way while a list was read. */
const OVERLAP = 5_000;

/**
 * Whether the server cannot have known this when it made a list, at `asOf`. What is older it knew, and the same person may
 * have gone on with another device since. With `knew`, the last change it says it knew of for this buyer, that is exact.
 */
export const isSince = (asOf: string, { changedAt, sending }: Since, knew?: string | null) =>
  Boolean(sending) || (knew ? (changedAt ?? "") > knew : Date.parse(changedAt ?? "") > Date.parse(asOf) - OVERLAP);

/**
 * What was done after the server made a list at `asOf`, or without it since the page was loaded, by buyer: for the lists
 * that are about the marks themselves. `knew`: what the list says for each buyer it shows.
 */
export function useMarksSince(asOf?: string, knew?: ReadonlyMap<string, string | null | undefined>) {
  const all = useSyncExternalStore(subscribe, () => since, () => NOTHING);
  return useMemo(() => (asOf ? new Map([...all].filter(([id, done]) => isSince(asOf, done, knew?.get(id)))) : all), [all, asOf, knew]);
}

/** The buyers hidden or blocked since the page was loaded. */
function useHiddenBuyers() {
  return useSyncExternalStore(subscribe, () => hidden, () => NOBODY);
}

/**
 * Whether a list leaves somebody out without asking the server again: blocked, or hidden after their card was made. A card
 * says to the millisecond what it knew (`changedAt`): one that is newer than what this tab knows is right.
 */
export function isAway(id: string, changedAt: string | null | undefined) {
  const done = since.get(id);
  return blocked.has(id) || Boolean(done?.hidden && (done.sending || (done.changedAt ?? "") >= (changedAt ?? "")));
}
export function useAway() {
  const away = useHiddenBuyers();
  return useCallback((id: string, changedAt: string | null | undefined) => away.has(id) && isAway(id, changedAt), [away]);
}

/** Runs it as soon as nothing that was pressed is on its way: what the server says before that does not know of it. */
export function onceSent(run: () => void) {
  if (!presses.size) return run();
  const stop = subscribe(() => {
    if (presses.size) return;
    stop();
    run();
  });
}

type Marked = Partial<Pick<Marks, "hidden" | "saved">> & { id: string; name: string };
const said = ({ hidden: wasHidden, name }: Marked, mark: Mark) =>
  mark === "SAVED" ? `${name} saved` : mark === "HIDDEN" ? `${name} hidden` : wasHidden ? `${name} is no longer hidden` : `${name} removed from Saved`;

/**
 * Saves, hides or neither. The page shows it at once; the message with its undo follows when the server has it. An older one
 * about the same buyer goes at once. The undo leads back to what was on the screen before, in the same place of the list.
 */
export function markBuyer(buyer: Marked, mark: Mark) {
  const { id } = buyer;
  dropToast(id);
  const before = buyer.hidden ? "HIDDEN" : buyer.saved ? "SAVED" : "NONE";
  void press(id, { before, wanted: mark }, (taken) => {
    const at = taken?.mark === before ? taken.at : undefined;
    toast(said(buyer, mark), { label: "Undo", onClick: () => void press(id, { at, before: mark, wanted: before }) }, id);
  });
}

export const hideBuyer = (id: string, { name = "Buyer", saved = false } = {}) => markBuyer({ id, name, saved }, "HIDDEN");

type Taken = ChangedMarks["before"];
/** `at`: when they were marked like that before. */
type Press = { at?: string; before: Mark; then?: (taken: Taken) => void; wanted: Mark };

/** One request at a time for each buyer, and only the last press counts. */
async function press(id: string, next: Press, then?: Press["then"]) {
  const underWay = presses.get(id);
  const mine: Press = Object.assign(underWay ?? {}, { at: undefined, ...next, then });
  presses.set(id, mine);
  show(id);
  if (underWay) return;
  let settled = next.before;
  let taken: Taken;
  try {
    while (settled !== mine.wanted) {
      const { at, wanted } = mine;
      const answer = await postMarks(id, { mark: wanted, since: at ?? (taken?.mark === wanted ? taken.at : undefined) });
      taken = answer.before ?? taken;
      if (settled === "HIDDEN" || wanted === "HIDDEN") recounted = Date.now();
      settled = wanted;
      keep(id, answer);
    }
    mine.then?.(taken);
  } catch (error) {
    explain(error);
  } finally {
    presses.delete(id);
    settle(id, answers.get(id));
  }
}

/** The server has it. Other tabs hear of it only now, because some of them ask the server for more about the buyer. */
function settle(id: string, marks: Marks | undefined) {
  if (!marks) return show(id);
  learn(id, marks);
  tabs?.postMessage({ by: currentPerson(), id, marks, recounted } satisfies News);
}

/** After blocking a buyer: they leave every open list. With null after unblocking somebody: from then on the server's answer counts. */
export function blockedBuyer(id: string | null) {
  recounted = Date.now();
  keepBlocked(id);
  tabs?.postMessage({ blocked: id, by: currentPerson(), recounted } satisfies News);
}

const HALF_A_DAY = 12 * 3_600_000;

/**
 * Whether the page counts as a visit although nothing on it is new: the last one never arrived, or is long ago. The
 * server lets a seller read on without limit only about buyers they opened within a day.
 */
export const visitIsDue = (viewedAt: string | null, asOf: string) => !viewedAt || Date.parse(asOf) - Date.parse(viewedAt) > HALF_A_DAY;

/** When a visit was last sent, by the clock of this browser. */
const visits = new Map<string, number>();

/**
 * The buyer's page is on the screen, as it was read at `asOf`. Nobody waits for it, and nobody is told when it fails.
 * There and back again within a minute is one visit, unless the page says that something is new (`updatedAt`). What
 * counts in the end is the time of the server, because it is compared with the server's time of the change.
 */
export function viewBuyer(id: string, { asOf, updatedAt }: { asOf: string; updatedAt: string | null }) {
  const now = Date.now();
  if (now - (visits.get(id) ?? 0) < 60_000 && !isNews({ updatedAt, viewedAt: since.get(id)?.viewedAt ?? null })) return;
  visits.set(id, now);
  postMarks(id, { asOf, viewed: true }).then((marks) => settle(id, marks), () => {});
}

/**
 * Writes a note over one of the texts in `over` ("" for none). The answer is the note the server has now: another one
 * was written elsewhere in the meantime.
 */
export async function noteBuyer(id: string, note: string, over: string[]) {
  const marks = await postMarks(id, { note: note || null, over });
  settle(id, marks);
  return marks.note ?? "";
}

/** The same for what a buyer wants to remember about a home they were invited to. */
export async function noteHome(inviteId: string, note: string, over: string[]) {
  return (await post<{ note: string | null }>(`/buyer/invites/${encodeURIComponent(inviteId)}/note`, { note: note || null, over })).note ?? "";
}

/** What the server answered, in words for the person. */
export class Refusal extends Error {
  constructor(message: string, readonly code: string) { super(message); }
}

function explain(error: unknown) {
  if (error instanceof Refusal) toastRefusal(error);
  // It may have arrived all the same. Pressing again does no harm: the server keeps the last answer to a press, not a count.
  else toast(navigator.onLine ? "LiberDoor didn't answer. Try again." : "You seem to be offline. Try again when you're connected.");
}

const postMarks = (id: string, change: MarkChange) => post<ChangedMarks>(`/buyers/${encodeURIComponent(id)}/marks`, change);

/** Once somebody else has logged in here, nobody waits for an answer to the first person any more. */
async function post<Answer>(address: string, change: object): Promise<Answer> {
  const by = currentPerson();
  try {
    return await ask(address, change, by) as Answer;
  } finally {
    if (by !== currentPerson()) await new Promise(() => {});
  }
}

async function ask(address: string, change: object, by: string): Promise<unknown> {
  // keepalive: a note typed just before the page closes still arrives.
  const response = await fetch(address, {
    body: JSON.stringify(change), headers: { "Content-Type": "application/json", [PERSON_HEADER]: by }, keepalive: true, method: "POST", redirect: "manual",
    signal: AbortSignal.timeout(20_000),
  });
  if (response.ok) return response.json();
  // Somebody who was logged out elsewhere is sent to the login page, whose answer would look like a success.
  if (response.type === "opaqueredirect") throw new Refusal("You're logged out. Log in again.", "SIGNED_OUT");
  const answer = await response.json().catch(() => null) as { code?: string; error?: string } | null;
  throw new Refusal(answer?.error ?? "That didn't work. Try again.", answer?.code ?? "FAILED");
}
