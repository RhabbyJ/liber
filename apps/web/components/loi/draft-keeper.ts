import { sameValue, type LoiRole, type LoiTerms } from "@liber/validators/src/loi-terms";
import type { ActionResult } from "../../lib/action-result";
import { currentPerson, PERSON_HEADER } from "../../lib/whose-tab";
import { carriedOver } from "./proposal";

/** Whether what somebody wrote is safe. `refused` says in words why it is not. */
export type Saving = { kind: "idle" | "offline" | "saved" | "saving" } | { code?: string; kind: "refused"; words: string };
/** `version` is another number with every save, and always a higher one: it stands for these terms and no others. */
type Saved = { terms: LoiTerms; version: number };
/** What the server knows: the version this draft answers, and the draft as it was saved last (0 for never). */
export type DraftSource = Saved & { base: LoiTerms | null; letterId: string; role: LoiRole; sequence: number };
type DraftView = {
  /** Another tab or device saved something else. The person has to say which one counts. */
  elsewhere: Saved | null;
  /** The other person sent a new version while this was written, and it now stands on top of that. */
  moved: boolean;
  saving: Saving;
  terms: LoiTerms;
};

const PAUSE = 600;
const RETRY = [3_000, 10_000, 30_000];
/** Browsers send at most 64 KB when a page goes away. */
const WITH_THE_PAGE = 60_000;

export type DraftKeeper = ReturnType<typeof keepDraft>;

/**
 * Saves what somebody writes while they type: after a short pause, one request at a time and the newest words last.
 * While the server can't be reached it keeps trying. `onLetterChanged` is called when the letter itself has moved on; the
 * page then brings the new version to `follow()`, and the changes go on top of it.
 */
export function keepDraft(source: DraftSource, onLetterChanged: () => void, request: typeof fetch = (...of) => fetch(...of)) {
  let { base, letterId, sequence, terms, version } = source;
  /** Every draft up to this number was thrown away here. A page that shows one of them is an old copy. */
  let gone = 0;
  /** A whole first letter was thrown away: the next page brings the terms to begin with. */
  let blank = false;
  let dirty = false;
  /** Goes up with everything somebody writes. Whoever goes on after "Submit" or "Discard" no longer means it. */
  let written = 0;
  /** Being thrown away: nothing is sent, or it would come back. */
  let ending = false;
  let failures = 0;
  /** Sent, but the answer never came. */
  let lost: LoiTerms | null = null;
  let running: Promise<boolean> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let view: DraftView = { elsewhere: null, moved: false, saving: { kind: version ? "saved" : "idle" }, terms };
  const listeners = new Set<() => void>();
  const show = (next: Partial<DraftView>) => {
    view = { ...view, ...next };
    for (const listener of listeners) listener();
  };
  const notSaved = (saving: Saving, { again = false } = {}) => {
    dirty = true;
    if (again) timer = setTimeout(flush, RETRY[Math.min(failures, RETRY.length - 1)]);
    failures = again ? failures + 1 : 0;
    show({ saving });
    return false;
  };

  async function send(): Promise<boolean> {
    // Words whose answer never came go out once more before newer ones: only the server knows whether it has them.
    const sent = lost ??= terms;
    dirty = sent !== terms;
    show({ saving: { kind: "saving" } });
    const about = { letterId, sequence };
    /** The page has brought a newer version meanwhile, and what was written stands on that. */
    const isOver = () => about.letterId !== letterId || about.sequence !== sequence;
    let answer: { code?: string; draft?: Saved; error?: string; version?: number };
    let status: number;
    try {
      const body = JSON.stringify({ sequence, terms: sent, version });
      const response = await request(`/api/loi/negotiations/${letterId}/draft`, {
        body, headers: { "Content-Type": "application/json", [PERSON_HEADER]: currentPerson() },
        // A save that has begun arrives, even when the page goes away.
        keepalive: new Blob([body]).size < WITH_THE_PAGE, method: "PUT", signal: AbortSignal.timeout(20_000),
      });
      ({ status } = response);
      answer = await response.json();
    } catch {
      return isOver() || notSaved({ kind: "offline" }, { again: true });
    }
    if (isOver()) return true;
    if (status < 500) lost = null;
    if (status < 300) {
      failures = 0;
      version = answer.version!;
      show({ saving: { kind: "saved" } });
      return true;
    }
    if (answer.code === "DRAFT_CHANGED" && answer.draft) show({ elsewhere: answer.draft });
    if (answer.code === "LETTER_CHANGED") onLetterChanged();
    const words = status === 413 ? "This letter is too long to be saved. Shorten one of its texts." : answer.error ?? "Not saved";
    return notSaved({ code: answer.code, kind: "refused", words }, { again: status === 429 || status >= 500 });
  }

  /** Saves everything written so far. False when that did not work. */
  async function flush(): Promise<boolean> {
    clearTimeout(timer);
    while (running) await running;
    // Nothing is sent while somebody is asked which of two drafts counts. What they say goes on from there.
    if (!dirty || ending || view.elsewhere) return !dirty;
    running = send();
    const done = await running;
    running = null;
    return done && flush();
  }

  /** Saves the rest and tells which draft that is, or why it could not. A letter nobody touched is saved as it stands. */
  async function save(): Promise<{ code: string; message: string; ok: false } | { ok: true; version: number }> {
    if (!version) dirty = true;
    if ((await flush()) && version) return { ok: true, version };
    const { saving } = view;
    return saving.kind === "refused"
      ? { code: saving.code ?? "NOT_SAVED", message: saving.words, ok: false }
      : { code: "NOT_SAVED", message: "Your last changes are not saved yet. Check your connection, then try again.", ok: false };
  }

  return {
    change(next: LoiTerms) {
      terms = next;
      written += 1;
      blank = false;
      dirty = true;
      // From the first key on: "Saved" never stands beside something that is not.
      show({ saving: view.saving.kind === "idle" || view.saving.kind === "saved" ? { kind: "saving" } : view.saving, terms });
      clearTimeout(timer);
      timer = setTimeout(flush, PAUSE);
    },
    /** Throws it away, first `onServer`. When that does not work, or somebody goes on writing meanwhile, it is all still here. */
    async discard(onServer: () => Promise<ActionResult<{ gone: number }>>): Promise<ActionResult> {
      const before = written;
      ending = true;
      while (running) await running;
      const result = await onServer();
      ending = false;
      if (result.ok) {
        clearTimeout(timer);
        ({ gone } = result.data!);
        lost = null;
        version = 0;
        dirty = written !== before;
        if (!dirty) {
          blank = !base;
          terms = base ?? terms;
          show({ elsewhere: null, moved: false, saving: { kind: "idle" }, terms });
          return result;
        }
      }
      void flush();
      return result.ok ? { code: "WENT_ON", message: "Not discarded, because you went on writing.", ok: false } : result;
    },
    flush,
    /** The page was read again. What the server has counts, unless something newer is written here, or it is an old copy of the page. */
    follow(next: DraftSource) {
      const same = next.letterId === letterId && next.sequence === sequence;
      const isOld = same ? next.version <= Math.max(gone, version) && !(blank && !next.version) : next.letterId === letterId && next.sequence < sequence;
      const isOpen = dirty || running !== null;
      if (isOld || (same && isOpen)) return;
      const carried = !same && isOpen && base && next.base ? carriedOver({ base, draft: terms, newer: next.base, role: next.role }) : null;
      // The server has carried over what it had. Only what it does not have yet is sent.
      const mine = carried && !sameValue(carried, next.terms) ? carried : null;
      ({ base, letterId, sequence, version } = next);
      blank = false;
      lost = null;
      terms = mine ?? next.terms;
      dirty = mine !== null;
      show({ elsewhere: null, moved: same ? view.moved : base !== null && !sameValue(terms, base), saving: { kind: version ? "saved" : "idle" }, terms });
      if (mine) void flush();
    },
    save,
    settle(which: "here" | "there") {
      const { elsewhere } = view;
      if (!elsewhere) return;
      ({ version } = elsewhere);
      if (which === "there") ({ terms } = elsewhere);
      dirty = which === "here";
      show({ elsewhere: null, saving: { kind: "saved" }, terms });
      void flush();
    },
    /**
     * Submits through `onServer` what stands here, and nothing else. When the server has another draft by now, or none, this
     * one is saved once more: then it goes out, or the person is asked which of the two counts.
     */
    async submit(onServer: (version: number) => Promise<ActionResult>): Promise<ActionResult> {
      const [before, seen] = [written, terms];
      const wentOn = { code: "WENT_ON", message: "Not submitted, because you went on writing. Check your letter once more, then submit it.", ok: false } as const;
      const saveSeen = async () => {
        const saved = await save();
        return saved.ok && written !== before ? wentOn : saved;
      };
      const saved = await saveSeen();
      if (!saved.ok) return saved;
      const result = await onServer(saved.version);
      if (result.ok || result.code !== "DRAFT_GONE") return result;
      if (written !== before) return wentOn;
      // The page is read again with every answer. When it has brought the other draft already, nobody has seen that one yet.
      if (terms !== seen) return result;
      dirty = true;
      const again = await saveSeen();
      return again.ok ? onServer(again.version) : again;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /**
     * Whether something would be lost if the page went away now. What was typed a moment ago is not: it leaves with the
     * page. Words behind a running request are, because only its answer tells which draft they follow.
     */
    unsaved: () => dirty && (running !== null || view.saving.kind === "offline" || view.saving.kind === "refused"),
    view: () => view,
  };
}
