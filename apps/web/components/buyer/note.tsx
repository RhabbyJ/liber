"use client";

import { useEffect, useId, useState } from "react";
import type { Marks } from "../../server/search/marks";
import { Icon } from "../icon";
import { LogInLink } from "../ui/form";
import { useMarks } from "./marks";
import styles from "./note.module.css";
import { bringBack, homeNote, inField, lengthOf, MOST, saveNote, showNote, typeNote, useDraft, useHomeNotes } from "./notes";

/** What a seller wants to remember about a buyer. */
export function Note({ buyerProfileId, marks, name }: { buyerProfileId: string; marks: Marks; name: string }) {
  return <Field id={buyerProfileId} name={name} note={useMarks(buyerProfileId, marks).note ?? ""} placeholder={`What to remember about ${name}`} />;
}

/** What a buyer wants to remember about a home, by the invite for it. */
export function HomeNote({ inviteId, name, note }: { inviteId: string; name: string; note: string }) {
  return <Field id={homeNote(inviteId)} name={name} note={useHomeNotes()(inviteId, note)} placeholder="What to remember about this home" />;
}

/** On the lists of homes: a note that never got away goes out on the next visit. The heart does that for sellers. */
export function SendNotes() {
  useEffect(bringBack, []);
  return null;
}

/** It saves itself. `id` is what notes.ts calls it by, `note` what the server has. */
function Field({ id, name, note, placeholder }: { id: string; name: string; note: string; placeholder: string }) {
  const { draft, isJoined } = useDraft(id);
  const [typed, setTyped] = useState<string | null>(null);
  const fieldId = useId();
  const text = inField(draft, typed, note);
  const length = lengthOf(text);
  const over = length - MOST;
  const problem = draft?.problem;
  useEffect(() => showNote(id), [id]);
  useEffect(bringBack, []);

  return (
    <div className={`field ${styles.note}`}>
      <label htmlFor={fieldId}>Your note</label>
      <textarea
        aria-describedby={`${fieldId}-hint`}
        aria-invalid={over > 0 || undefined}
        autoComplete="off" // it saves itself, so no browser may put an old text back
        className="input"
        id={fieldId}
        onBlur={() => void saveNote(id)}
        onChange={({ currentTarget: { value } }) => {
          setTyped(value);
          typeNote(id, name, value, note);
        }}
        placeholder={placeholder}
        rows={1}
        value={text}
      />
      <div className={styles.below}>
        <p className="field-hint" id={`${fieldId}-hint`}>Only you can see this.</p>
        {length > MOST - 100 && over <= 0 ? <span className={`meta ${styles.count}`}>{length} of {MOST}</span> : null}
        <span aria-live="polite" className="meta">{over > 0 || problem ? null : draft ? "Saving…" : typed === null ? null : "Note saved"}</span>
      </div>
      <div aria-live="polite">
        {isJoined ? <p className="field-hint">You also changed this note somewhere else. Both texts are here now.</p> : null}
        {over > 0 ? <p className="field-error"><Icon name="info" size={16} />{over === 1 ? "1 character" : `${over} characters`} too long. Shorten it and it saves itself.</p>
          : problem ? (
            <p className="field-error">
              <Icon name="info" size={16} />
              {problem.code === "SIGNED_OUT" ? <span>Not saved: You&rsquo;re logged out. <LogInLink /></span>
                : <span>Not saved: {problem.message}{problem.code === "OTHER_PERSON" ? null : <> <button className="link" onClick={() => void saveNote(id)} type="button">Try again</button></>}</span>}
            </p>
          ) : null}
      </div>
    </div>
  );
}
