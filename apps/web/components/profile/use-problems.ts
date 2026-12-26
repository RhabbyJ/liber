"use client";

import { useEffect, useRef, useState } from "react";
import { mistakesIn, problemsIn, type BuyerAnswers, type ProfilePart } from "../../lib/buyer-profile";
import type { AreaBox } from "../area/area-combobox";

/**
 * When to say that something is wrong: not while somebody is still typing, but when they leave a field (`look`) or want
 * to go on (`isRight`, which also asks for what is missing). What was wrong before they came is said at once. A message
 * goes the moment it is no longer true. `latest`: the answers of this moment, which can be newer than the page.
 */
export function useProblems(part: ProfilePart, answers: BuyerAnswers, latest: () => BuyerAnswers) {
  const formRef = useRef<HTMLFormElement>(null);
  const boxRef = useRef<AreaBox>(null);
  const isLooking = useRef(false);
  const [seen, setSeen] = useState({ all: false, answers, part });
  const now = problemsIn(part, answers);
  const then = seen.part === part ? (seen.all ? problemsIn : mistakesIn)(part, seen.answers) : {};
  const isRefused = useRef(false);

  // The reason comes with the next drawing. Under a large box it can be behind the buttons.
  useEffect(() => {
    if (isRefused.current) formRef.current?.querySelector(".field-error")?.scrollIntoView({ block: "nearest" });
    isRefused.current = false;
  }, [seen]);

  /** Whether the part can be left. If not, the keyboard is where something is missing. */
  async function isRight() {
    if (isLooking.current) return false;
    // Some boxes finish what was typed when they are left. On an iPhone a press on a button leaves none.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    isLooking.current = true;
    // A place that is only typed is taken like with Enter, or the box says what is missing.
    const isTaken = await (boxRef.current?.take() ?? true);
    isLooking.current = false;
    if (!isTaken || !formRef.current) return false;
    setSeen({ all: true, answers: latest(), part });
    const wrong = Object.keys(problemsIn(part, latest()));
    isRefused.current = wrong.length > 0;
    if (wrong.length) focusField(formRef.current, wrong);
    return !wrong.length;
  }

  return {
    boxRef, formRef, isRight,
    look: () => afterPress(() => setSeen((before) => ({ all: before.part === part && before.all, answers: latest(), part }))),
    problems: Object.fromEntries(Object.entries(now).filter(([field]) => field in then)) as typeof now,
  };
}

/**
 * Whoever leaves a field by pressing something else is told what is wrong once the press is over. A message in between
 * moves what was pressed away from under the mouse, and nothing would happen.
 */
function afterPress(run: () => void) {
  if (document.querySelector(":active")) window.addEventListener("pointerup", () => setTimeout(run), { once: true });
  else run();
}

/** Puts the keyboard into the first of these fields, or on what the field marks as its easiest start. */
function focusField(root: HTMLElement, fields: string[]) {
  const field = Array.from(root.querySelectorAll<HTMLElement>("[data-field]")).find(({ dataset }) => fields.includes(dataset.field!));
  (field?.querySelector<HTMLElement>("[data-start]") ?? field?.querySelector<HTMLElement>("input, textarea"))?.focus();
}
