import type { ActionResult } from "../../lib/action-result";
import { formOfPart, mistakesIn, PART_FIELDS, PARTS, textOfPart, type BuyerAnswers, type ProfilePart } from "../../lib/buyer-profile";
import type { Refusal } from "./trouble";

/** "waiting": not saved yet, and something else says why: the shell that there is no connection, or the field what is wrong in it. */
export type SaveState = "failed" | "idle" | "saved" | "saving" | "waiting";
/** A change, or how to get to it from the answers of this moment. */
export type Change = Partial<BuyerAnswers> | ((answers: BuyerAnswers) => Partial<BuyerAnswers>);
export type Autosave = ReturnType<typeof createAutosave>;
type Send = (part: ProfilePart, form: FormData) => Promise<ActionResult>;

const PAUSE_MS = 700;
/** After these nothing else gets through either, and after the first two nobody knows whether this did. */
const UNSURE = ["UNANSWERED", "UNAVAILABLE"];
const LOST = [...UNSURE, "OTHER_PERSON", "OUTDATED", "SIGNED_OUT"];

/** What the server has, and what kept it from having more. */
type Kept = {
  lost: Refusal | null;
  /** What the server did not want, by part. Asking again only makes sense once it is something else. */
  refused: Partial<Record<ProfilePart, { refusal: Refusal; text: string }>>;
  /** The parts as the server had them when it answered last. */
  stored: Record<string, string>;
  /** Parts it may have in another way than `stored` says. */
  unsure: readonly ProfilePart[];
};

/**
 * The answers of a first profile, kept on the server while somebody gives them: after a short pause, part by part, one
 * request at a time. What cannot be saved stays here, and `view` says so. `begun`: the answers as the server has them.
 * `typed`: what was changed before and never arrived there.
 */
export function createAutosave(begun: BuyerAnswers, send: Send, typed: Partial<BuyerAnswers> = {}) {
  let answers: BuyerAnswers = { ...begun, ...typed };
  let kept: Kept = { lost: null, refused: {}, stored: Object.fromEntries(PARTS.map((part) => [part, textOfPart(part, begun)])), unsure: [] };
  let hasSaved = false;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const isStored = (part: ProfilePart) => !kept.unsure.includes(part) && textOfPart(part, answers) === kept.stored[part];
  /** What cannot be right yet waits until it is. */
  const isReady = (part: ProfilePart) => !isStored(part) && textOfPart(part, answers) !== kept.refused[part]?.text && !Object.keys(mistakesIn(part, answers)).length;

  /** What is wrong with what is there now. */
  function refusal() {
    const part = PARTS.find((one) => kept.refused[one]?.text === textOfPart(one, answers));
    return kept.lost ?? (part ? kept.refused[part]!.refusal : null);
  }

  function look() {
    const found = refusal();
    const trouble = found?.offline ? null : found?.code === "UNANSWERED" ? { ...found, message: "LiberDoor didn't answer. Your last answer isn't saved yet." } : found;
    const state: SaveState = trouble ? "failed" : PARTS.every(isStored) ? (hasSaved ? "saved" : "idle") : found || !PARTS.some(isReady) ? "waiting" : "saving";
    return { answers, state, trouble };
  }
  let view = look();

  function keep(change: Partial<Kept>) {
    kept = { ...kept, ...change };
    view = look();
    for (const listener of listeners) listener();
  }

  async function run() {
    for (let part = PARTS.find(isReady); part; part = PARTS.find(isReady)) {
      const text = textOfPart(part, answers);
      const result = await send(part, formOfPart(part, answers, kept.unsure.includes(part) ? undefined : kept.stored[part]));
      const others = kept.unsure.filter((one) => one !== part);
      if (result.ok) {
        hasSaved = true;
        keep({ lost: null, stored: { ...kept.stored, [part]: text }, unsure: others });
      } else if (LOST.includes(result.code)) {
        keep({ lost: result, unsure: UNSURE.includes(result.code) && !result.offline ? [...others, part] : kept.unsure });
        return;
      } else {
        keep({ lost: null, refused: { ...kept.refused, [part]: { refusal: result, text } } });
      }
    }
    if (kept.lost) keep({ lost: null });
  }

  /**
   * Saves at once, and answers what kept it from that. Several callers share one run. `again`: somebody wants to know it
   * now, so what was refused is sent as well, and the old message goes before the answer comes.
   */
  async function save(again = false): Promise<Refusal | null> {
    clearTimeout(timer);
    // Somebody else has logged in here. These answers are not theirs.
    if (kept.lost?.code === "OTHER_PERSON") return kept.lost;
    if (again) keep({ lost: null, refused: {} });
    await (running ??= run().finally(() => { running = null; }));
    return refusal();
  }

  return {
    change(change: Change) {
      answers = { ...answers, ...(typeof change === "function" ? change(answers) : change) };
      keep({});
      clearTimeout(timer);
      timer = setTimeout(() => void save(), PAUSE_MS);
    },
    save,
    /** Once more what the server lacks, because another window took it away. What else that window changed stays. */
    async saveMissing(fields: string[]) {
      await running;
      keep({ stored: Object.fromEntries(PARTS.map((part) => {
        const has = JSON.parse(kept.stored[part]!) as Record<string, string | string[]>;
        for (const field of fields) if (field in has) has[field] = Array.isArray(has[field]) ? [] : "";
        return [part, JSON.stringify(has)];
      })) });
      return save(true);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** The answers that were changed here and may not have arrived. */
    unsaved(): Partial<BuyerAnswers> {
      const isIn = (part: ProfilePart, field: string) => JSON.stringify(JSON.parse(textOfPart(part, answers))[field]) === JSON.stringify(JSON.parse(kept.stored[part]!)[field]);
      return Object.fromEntries(PARTS.flatMap((part) => PART_FIELDS[part].filter((field) => kept.unsure.includes(part) || !isIn(part, field)).map((field) => [field, answers[field]])));
    },
    view: () => view,
  };
}
