"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormAction } from "../../lib/action-result";
import { PART_FIELDS, PARTS, type BuyerAnswers, type ProfilePart } from "../../lib/buyer-profile";
import { saveAbout, saveAreas, saveFeatures, saveHome, saveMoney } from "../../server/buyer/actions";
import { call } from "../ui/call";
import { toast } from "../ui/toast";
import { createAutosave, type Autosave } from "./autosave";
import { isOutOfDate } from "./trouble";

export const SAVE_PART = { about: saveAbout, areas: saveAreas, features: saveFeatures, home: saveHome, money: saveMoney } as const satisfies Record<ProfilePart, FormAction<undefined>>;
const send = (part: ProfilePart, form: FormData) => call(SAVE_PART[part], form);
/** Not every connection that comes back says so. */
const AGAIN_MS = 10_000;

/** What became of the answers a page came with. The browser's Back brings that page as it came, not as it was left. */
const left = new WeakMap<BuyerAnswers, Autosave>();
/** The answers that were left last with something in them that could not be saved. Somebody else can log in in the same tab. */
let unsent: { autosave: Autosave; person: string } | null = null;

/**
 * Keeps the answers of the first profile on the server, see `createAutosave`. Whoever leaves the page and comes back in
 * the same tab goes on with everything they typed. `person`: whose answers they are. `taken`: what is filled in for them, and
 * saved like anything typed.
 */
export function useAutosave(initial: BuyerAnswers, person: string, taken: Partial<BuyerAnswers> = {}) {
  const [autosave] = useState(() => left.get(initial) ?? createAutosave(initial, send, unsent?.person === person ? unsent.autosave.unsaved() : taken));
  const view = useSyncExternalStore(autosave.subscribe, autosave.view, autosave.view);
  const isHere = useRef(false);

  useEffect(() => {
    /** Away: nothing waits for the pause any more. Back, maybe from logging in again: what failed gets another try. */
    const onTurn = () => void autosave.save(document.visibilityState === "visible");
    const onOnline = () => void autosave.save(true);
    const onClose = (event: BeforeUnloadEvent) => { if (!isOutOfDate(autosave.view().trouble) && Object.keys(autosave.unsaved()).length) event.preventDefault(); };
    isHere.current = true;
    left.set(initial, autosave);
    void autosave.save(true);
    document.addEventListener("visibilitychange", onTurn);
    window.addEventListener("online", onOnline);
    window.addEventListener("beforeunload", onClose);
    return () => {
      document.removeEventListener("visibilitychange", onTurn);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("beforeunload", onClose);
      isHere.current = false;
      // On to another page of the site, maybe before the pause was over.
      void autosave.save().then((refusal) => {
        if (isHere.current) return;
        const fields = Object.keys(autosave.unsaved());
        unsent = fields.length ? { autosave, person } : null;
        const part = PARTS.find((one) => PART_FIELDS[one].some((field) => fields.includes(field)));
        // Nobody sees "Not saved" any more. Every part has the name of its question.
        if (part && refusal?.code !== "OTHER_PERSON") toast("Your last answer isn't saved.", { href: `/buyer/profile?step=${part}`, label: "Go back" });
      });
    };
  }, [autosave, initial, person]);

  const code = view.trouble?.code;
  useEffect(() => {
    if (code !== "UNANSWERED" && code !== "UNAVAILABLE") return;
    const timer = setInterval(() => void autosave.save(), AGAIN_MS);
    return () => clearInterval(timer);
  }, [autosave, code]);

  /** `latest`: the answers of this moment. A page that is just being drawn can be a little behind. */
  return { ...view, change: autosave.change, latest: () => autosave.view().answers, save: autosave.save, saveMissing: autosave.saveMissing };
}
