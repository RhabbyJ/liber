"use client";

import { hasContactDetails, INVITE_NOTE_MAX, inviteText, NO_CONTACT_DETAILS, OPENINGS, type Opening } from "@liber/validators";
import { useId, useRef } from "react";
import { Field, Textarea } from "../ui/form";
import { askFor } from "./ask-for";
import styles from "./words-box.module.css";

export type Draft = { note: string; opening: Opening };

/**
 * What the seller says: a sentence to begin with, and their own words right under it, as one letter. `last` is what they
 * wrote about this home before, to somebody else.
 */
export function WordsBox({ draft, last, name, onDraft }: { draft: Draft; last: Draft | null; name: string; onDraft: (draft: Draft) => void }) {
  const titleId = useId();
  const own = useRef<HTMLTextAreaElement>(null);
  const { note, opening } = draft;
  const { hint, placeholder } = askFor(opening, name);
  return (
    <section className={styles.words}>
      <h2 id={titleId}>Your message</h2>
      <div aria-labelledby={titleId} className="chips" role="radiogroup">
        {OPENINGS.map(({ label, value }) => (
          <label className="chip" key={value}>
            <input checked={value === opening} name="opening" onChange={() => onDraft({ ...draft, opening: value })} type="radio" value={value} />{label}
          </label>
        ))}
      </div>
      <Field
        error={hasContactDetails(note) ? NO_CONTACT_DETAILS : undefined}
        hideLabel
        hint={hint}
        label="Your own words"
        name="note"
        optional
      >
        <div className={styles.letter}>
          <p aria-live="polite">{inviteText({ name, opening })}</p>
          <Textarea max={INVITE_NOTE_MAX} onChange={(event) => onDraft({ ...draft, note: event.currentTarget.value })} placeholder={placeholder} ref={own} rows={3} value={note} />
          {last && !note ? (
            <button
              className={`button ghost sm ${styles.last}`}
              // The button goes. Whoever uses a keyboard is taken to the words; on a phone that would cover "Send invite".
              onClick={(event) => { onDraft(last); if (event.detail === 0) own.current?.focus(); }}
              type="button"
            >
              Same words as last time
            </button>
          ) : null}
        </div>
      </Field>
    </section>
  );
}
