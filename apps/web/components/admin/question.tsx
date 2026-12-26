"use client";

import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ActionResult, FormAction } from "../../lib/action-result";
import { ActionForm, LeaveButton, Refusal, SubmitButton } from "../ui/form";
import { toast } from "../ui/toast";
import { isHeld } from "../ui/way-out";
import { useDeciding } from "./deciding";
import styles from "./question.module.css";

type Props<T> = {
  action: FormAction<T>;
  /** The fields. What was typed in them is kept by whoever draws them, so that it is still there when the question opens again. */
  children: ReactNode;
  className?: string;
  /** The verb on the confirming button. */
  confirm: string;
  danger?: boolean;
  fields?: Record<string, number | string>;
  label: ReactNode;
  /** The key that opens it, see keys.tsx. */
  letter?: string;
  /** Only once the documents have been on the screen. */
  looked?: boolean;
  /** What will happen, and to whom. */
  means?: ReactNode;
  /** It is decided: what was typed is not needed any more. */
  onDone?: () => void;
  title: string;
};

/**
 * A decision that asks something first. The question opens in the bar at the bottom, never over the page: whoever turns
 * something down looks at it while they write. When another admin was faster, it closes and a toast says so: the page
 * shows by then what they decided. Anything else that is wrong stands in the question.
 */
export function Question<T>({ className = "button secondary", label, letter, looked = false, ...panel }: Props<T>) {
  // Once somebody else has decided, or sent something new, it is no longer the question that was opened.
  const id = [useId(), panel.title, panel.fields?.seen].join(" ");
  const { ask, asked, bar, isBlind, may } = useDeciding()!;
  const button = useRef<HTMLButtonElement>(null);
  const opened = useRef<string | null>(null);
  const isGone = looked && isBlind;
  const isOpen = asked === id && !isGone;
  useEffect(() => {
    if (isOpen) opened.current = id;
    else if (asked !== null && asked !== opened.current) opened.current = null; // another one took its place
    else if (asked === null && opened.current) {
      opened.current = null;
      button.current?.focus({ preventScroll: true });
    }
  }, [asked, id, isOpen]);
  // When the page no longer asks this, the bar shows again what can be decided now.
  useEffect(() => (isOpen ? () => ask((now) => (now === id ? null : now)) : undefined), [ask, id, isOpen]);
  if (isGone) return null;
  return (
    <>
      <button aria-expanded={isOpen} aria-haspopup="dialog" aria-keyshortcuts={letter} className={className} onClick={() => { if (may(looked)) ask(id); }} ref={button} type="button">{label}</button>
      {isOpen && bar ? createPortal(<Panel {...panel} close={() => ask(null)} />, bar) : null}
    </>
  );
}

const overtaken = ({ code }: Extract<ActionResult<never>, { ok: false }>) => code === "CONFLICT" || code === "NOT_FOUND";

function Panel<T>({ action, children, close, confirm, danger = true, fields, means, onDone, title }: Omit<Props<T>, "className" | "label" | "letter" | "looked"> & { close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // The reason it has already comes into view, however far down it stands.
  useLayoutEffect(() => {
    const controls = [...ref.current!.querySelectorAll<HTMLInputElement>("input:not([type=hidden], :disabled)")];
    (controls.find(({ checked }) => checked) ?? controls[0])?.focus();
  }, []);

  return (
    <div
      aria-labelledby={titleId}
      className={styles.panel}
      data-immersive
      onKeyDown={(event: KeyboardEvent) => { if (event.key === "Escape" && !event.nativeEvent.isComposing && !isHeld(ref.current)) close(); }}
      ref={ref}
      role="dialog"
    >
      <ActionForm<T>
        action={action}
        className={styles.form}
        fields={fields}
        noValidate
        onRefused={(refusal) => {
          if (!overtaken(refusal)) return;
          toast(refusal.message);
          close();
        }}
        onSuccess={() => { onDone?.(); close(); }}
        refused={(refusal) => (overtaken(refusal) ? null : <Refusal refusal={refusal} />)}
      >
        <div className={styles.head}><h2 id={titleId}>{title}</h2>{means ? <p>{means}</p> : null}</div>
        <div className={styles.fields}>{children}</div>
        <div className={styles.foot}>
          <LeaveButton onClick={close} />
          <SubmitButton className={`button${danger ? " danger" : ""}`}>{confirm}</SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}
