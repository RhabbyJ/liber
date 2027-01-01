"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { FormAction } from "../../lib/action-result";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { ActionForm, DangerButton, Refusal, SubmitButton, useFormPending } from "../ui/form";
import styles from "./part.module.css";
import { useUnsaved } from "./unsaved";

export type HomeTarget = { homeId: string; version: number };
type Question = {
  /** Nothing is lost by it, so its button is not a red one. */
  harmless?: boolean;
  text: string;
  title: string;
};

const NOT_TYPED = ["homeId", "version", "was"];
const formOf = (part: HTMLElement | null) => part?.querySelector("form");
/** Everything the boxes would send by themselves, to compare it with what is saved. */
function typedIn(part: HTMLElement | null) {
  const form = formOf(part);
  return form ? JSON.stringify([...new FormData(form)].filter(([name]) => !NOT_TYPED.includes(name) && !name.startsWith("$"))) : "";
}

/** Whether this box holds something else than the page brought along. */
function isChanged(box: Element) {
  if (box instanceof HTMLSelectElement) return !box.selectedOptions[0]?.defaultSelected;
  if (box instanceof HTMLInputElement && (box.type === "checkbox" || box.type === "radio")) return box.checked !== box.defaultChecked;
  return (box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement) && box.value !== box.defaultValue;
}

/**
 * One part of a home's page, saved by itself. "Save" and "Undo" appear with the first change. What is saved on another
 * device, or tidied up by the server, shows at once, but never over something somebody is typing here.
 */
export function Part<T>({ action, asks, before, children, id, saved, target, title }: {
  action: FormAction<T>;
  /** What saving this would take away for good, or what looks like a slip of the finger. That is asked first. */
  asks?: (typed: FormData) => Question | null;
  /** Above the fields and not part of the form. */
  before?: ReactNode;
  /** The fields with what is saved in them. */
  children: ReactNode;
  id: string;
  /** What is saved, as text: another one means the fields have to be filled again. */
  saved: string;
  target: HomeTarget;
  title: string;
}) {
  const [filled, setFilled] = useState({ round: 0, saved });
  const [dirty, setDirty] = useState(false);
  const [changes, setChanges] = useState(0);
  const [sending, setSending] = useState(false);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [asked, setAsked] = useState<Question | null>(null);
  const agreed = useRef(false);
  /** Sent by a button elsewhere on the page, on the way to another part. */
  const inPassing = useRef(false);
  const part = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const was = useRef<HTMLInputElement>(null);
  /** What the boxes hold when nothing is changed. */
  const baseline = useRef("");
  const sent = useRef("");
  /** An answer got lost, so the server may have something else by now than what the boxes held. */
  const isUnsure = useRef(false);
  const focused = useRef<string | null>(null);
  const { keep } = useUnsaved();

  if (filled.saved !== saved && !dirty) setFilled({ round: filled.round + 1, saved });

  // After the boxes have got ready themselves: a number is only sent without its commas from then on.
  useEffect(() => {
    // Typed before the scripts were there. What was saved is not known then, so all of it is.
    const early = [...formOf(part.current)?.elements ?? []].some(isChanged);
    baseline.current = early ? "" : typedIn(part.current);
    // Also when it is not: new boxes that come together with the answer were compared before they were ready.
    setDirty(early);
  }, [filled.round]);
  useLayoutEffect(() => {
    // The box somebody pressed Enter in was just replaced by a new one.
    const name = focused.current;
    focused.current = null;
    if (name) part.current?.querySelector<HTMLElement>(`[data-field="${name}"] :is(input:not([type=hidden]), select, textarea)`)?.focus();
  }, [filled.round]);

  // Not while the event is still running: some boxes send their value through a hidden one, which follows a moment later.
  useLayoutEffect(() => {
    if (changes) setDirty(typedIn(part.current) !== baseline.current);
  }, [changes]);

  useLayoutEffect(() => {
    keep(id, !dirty ? null : sending && typedIn(part.current) === sent.current ? "saving" : "typed");
  }, [changes, dirty, id, keep, sending]);
  useLayoutEffect(() => () => keep(id, null), [id, keep]);

  /** Before the form itself hears of it. */
  function onSubmit(event: FormEvent) {
    const form = formOf(part.current);
    if (!form || event.target !== form || sending) return; // of a dialog in here, or an Enter too many
    inPassing.current = !agreed.current && !(event.nativeEvent as SubmitEvent).submitter;
    const question = agreed.current ? null : asks?.(new FormData(form));
    agreed.current = false;
    if (question) {
      event.preventDefault();
      event.stopPropagation();
      setAsked(question);
      return;
    }
    sent.current = typedIn(part.current);
    // So the server can tell what is changed here from what another device has changed since.
    was.current!.value = isUnsure.current ? "" : baseline.current;
  }

  return (
    <section aria-labelledby={`${id}-title`} className={`section ${styles.part}`} data-typed={dirty ? "" : undefined} id={id} onSubmitCapture={onSubmit} ref={part}>
      <h2 id={`${id}-title`} ref={heading} tabIndex={-1}>{title}</h2>
      {before}
      {/* Without "off" some browsers put back what stood here when somebody left, and it would look like a change of theirs. */}
      <ActionForm
        action={action}
        autoComplete="off"
        className={styles.form}
        fields={target}
        key={filled.round}
        noValidate
        onAnswer={() => { if (typedIn(part.current) === sent.current) keep(id, "busy"); }}
        onInput={() => setChanges((count) => count + 1)}
        onSuccess={() => {
          isUnsure.current = false;
          baseline.current = sent.current;
          const field = document.activeElement?.closest<HTMLElement>("[data-field]")?.dataset.field;
          focused.current = field ?? null;
          if (!field && !inPassing.current) heading.current?.focus({ preventScroll: true }); // "Save" goes away
          setChanges((count) => count + 1);
        }}
        onUnsure={() => { isUnsure.current = true; }}
        // Beside the button that was pressed. The top of a long part is out of sight then.
        refused={(refusal) => (bar ? createPortal(<Refusal refusal={refusal} />, bar) : <Refusal refusal={refusal} />)}
      >
        <input name="was" ref={was} type="hidden" />
        {children}
        {dirty ? (
          <SaveBar
            onSending={setSending}
            onUndo={() => {
              setFilled({ round: filled.round + 1, saved });
              setDirty(false);
              heading.current?.focus({ preventScroll: true });
            }}
            refused={setBar}
          />
        ) : null}
      </ActionForm>
      <Dialog onClose={() => setAsked(null)} open={asked !== null} title={asked?.title ?? ""}>
        <DialogBody><p>{asked?.text}</p></DialogBody>
        <DialogFoot>
          <button className="button secondary" data-focus="" onClick={() => setAsked(null)} type="button">Cancel</button>
          <DangerButton className={asked?.harmless ? "button" : undefined} onClick={() => { agreed.current = true; setAsked(null); formOf(part.current)?.requestSubmit(); }}>Save</DangerButton>
        </DialogFoot>
      </Dialog>
    </section>
  );
}

function SaveBar({ onSending, onUndo, refused }: { onSending: (sending: boolean) => void; onUndo: () => void; refused: (element: HTMLElement | null) => void }) {
  const sending = useFormPending();
  useLayoutEffect(() => {
    onSending(sending);
    return () => onSending(false);
  }, [onSending, sending]);
  return (
    <div className={`action-bar ${styles.save}`}>
      <div className={styles.refused} ref={refused} />
      <button className="button secondary" disabled={sending} onClick={onUndo} type="button">Undo</button>
      <SubmitButton>Save</SubmitButton>
    </div>
  );
}
