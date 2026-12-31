"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./steps.module.css";

// One question at a time, for the first profile and the first letter: on a phone the whole screen, from a tablet on a card.
// The form itself has the class `stepsForm`, and --aside when what stands beside it needs another width.

export const stepsForm = styles.flow!;

/** Where a new question starts: at the top, for the eyes and for the keyboard. `isBack`: it came from a later one. */
export function useQuestion(steps: readonly string[], step: string) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [shown, setShown] = useState({ isBack: false, step });
  if (shown.step !== step) setShown({ isBack: steps.indexOf(step) < steps.indexOf(shown.step), step });
  const before = useRef(step);
  useEffect(() => {
    if (before.current === step) return;
    before.current = step;
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);
  return { headingRef, isBack: shown.isBack };
}

/** `done` of `of` parts of the line at the top are green, and `where` says it in words. */
export function StepsCard({ aside, buttons, children, done, of, where }: { aside: ReactNode; buttons: ReactNode; children: ReactNode; done: number; of: number; where: ReactNode }) {
  return (
    <>
      <div className={styles.card}>
        <div className={styles.top}>
          <div aria-hidden="true" className="steps">{Array.from({ length: of }, (_, index) => <span data-done={index < done ? "" : undefined} key={index} />)}</div>
          {where}
        </div>
        {children}
        <div className={`action-bar ${styles.bar}`}>{buttons}</div>
      </div>
      <aside className={styles.aside}>{aside}</aside>
    </>
  );
}

/** Give it the step as its key, so that it slides in. */
export function Question({ children, note, onBlur, question: { headingRef, isBack }, text, title }: {
  children: ReactNode; note?: ReactNode; onBlur?: () => void; question: ReturnType<typeof useQuestion>; text: string; title: string;
}) {
  return (
    <div className={styles.step} data-back={isBack ? "" : undefined} onBlur={onBlur}>
      <div>
        <h1 ref={headingRef} tabIndex={-1}>{title}</h1>
        <p className="soft">{text}</p>
        {note}
      </div>
      {children}
    </div>
  );
}
