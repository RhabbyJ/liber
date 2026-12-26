"use client";

import { needsWords, REASON_NOTE_MAX, reasonOf } from "@liber/validators";
import { useState, type ReactNode } from "react";
import type { FormAction } from "../../lib/action-result";
import { Field, Textarea } from "../ui/form";
import styles from "./decide-button.module.css";
import { Question } from "./question";
import panel from "./question.module.css";
import type { Reason } from "./reasons";

export type Draft = { note: string; reason: string };

/** A decision with a reason: sentences to choose from, with room for own words. */
export function DecideButton<T>({ children, first, reader, reasons, ...question }: {
  action: FormAction<T>;
  /** What will happen, and to whom. */
  children?: ReactNode;
  className?: string;
  confirm: string;
  danger?: boolean;
  fields?: Record<string, number | string>;
  /** The words of the reason that is chosen when it opens: the one it has already, or a likely one. */
  first?: string | null;
  label: ReactNode;
  letter?: string;
  /** Who reads the reason. */
  reader: string;
  reasons: Reason[];
  title: string;
}) {
  const about = `${question.title} ${first ?? ""}`;
  const [known, setKnown] = useState(about);
  const [draft, setDraft] = useState(() => draftOf(reasons, first));
  const begin = () => { setKnown(about); setDraft(draftOf(reasons, first)); };
  // Somebody has changed the reason in the meantime, or decided, and it is another question now.
  if (known !== about) begin();
  return (
    <Question {...question} means={children} onDone={begin}>
      <div className={panel.list}><Reasons draft={draft} onDraft={setDraft} reasons={reasons} /></div>
      <Words draft={draft} onDraft={setDraft} reader={reader} reasons={reasons} />
    </Question>
  );
}

const draftOf = (reasons: Reason[], words: string | null | undefined): Draft => {
  const { note, value } = words ? reasonOf(reasons, words) : { note: "", value: "" };
  return { note, reason: value };
};

type Parts = { draft: Draft; onDraft: (draft: Draft) => void; reasons: Reason[] };

export function Reasons({ draft, onDraft, reasons }: Parts) {
  return (
    <Field group label="Reason" name="reason">
      <div className={styles.choices}>
        {reasons.map(({ label, value }) => (
          <label key={value}><input checked={draft.reason === value} name="reason" onChange={() => onDraft({ ...draft, reason: value })} type="radio" value={value} />{label}</label>
        ))}
      </div>
    </Field>
  );
}

export function Words({ draft, onDraft, reader, reasons }: Parts & { reader: string }) {
  const hint = reasons.find(({ value }) => value === draft.reason)?.hint;
  return (
    <div className={panel.words}>
      <Field hint={[reader, hint].filter(Boolean).join(" ")} label="In your own words" name="note" optional={!needsWords(draft.reason)}>
        <Textarea className={`input ${styles.words}`} max={REASON_NOTE_MAX} onChange={({ currentTarget: { value } }) => onDraft({ ...draft, note: value })} rows={2} value={draft.note} />
      </Field>
    </div>
  );
}
