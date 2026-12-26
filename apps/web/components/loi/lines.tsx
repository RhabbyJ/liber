"use client";

import { EMPTY_TERMS, type LoiKey, type LoiProblems, type LoiTerms } from "@liber/validators/src/loi-terms";
import { useEffect, useId, useRef } from "react";
import { flushSync } from "react-dom";
import { Icon } from "../icon";
import { EditLine } from "./edit-line";
import type { EditProps } from "./edit-parts";
import { canGo, hintFor, isMoot, LOI_FIELDS, LOI_KEYS, mayChange, nameOf, type LoiRow } from "./fields";
import { LetterLine, LetterLines } from "./letter-parts";
import styles from "./lines.module.css";
import { undone } from "./proposal";

/** The one line that is open, and the letter as it was at that moment. */
export type Opened = { key: LoiKey; terms: LoiTerms };
type LinesProps = {
  about: EditProps["about"];
  base: LoiTerms | null;
  /** What to say about a line that is not right yet. */
  errors: LoiProblems;
  /** Called with null when somebody is done with a line. */
  onOpen: (opened: Opened | null) => void;
  onTerms: (terms: LoiTerms) => void;
  opened: Opened | null;
  terms: LoiTerms;
};

/** Lines of a letter somebody is writing. Each one is changed where it stands; what the letter does not say yet can be added. */
export function Lines({ more, rows, ...props }: LinesProps & { more: LoiKey[]; rows: LoiRow[] }) {
  const { about: { role }, base, errors, onOpen, onTerms, opened, terms } = props;
  const adding = opened && more.includes(opened.key) ? opened.key : null;
  const shown = adding ? [...rows, { changed: false, key: adding, label: LOI_FIELDS[adding].label, value: "" }].sort((one, other) => LOI_KEYS.indexOf(one.key) - LOI_KEYS.indexOf(other.key)) : rows;
  // What nobody can read in the open line would be gone with it.
  const open = (key: LoiKey) => { if (!opened || !askAgain(document.getElementById(`line-${opened.key}`))) onOpen({ key, terms }); };
  const addable = more.filter((key) => key !== adding);
  return (
    <>
      <LetterLines>
        {shown.map((row) => {
          const { changed, gone, key, value } = row;
          const { edit, when } = LOI_FIELDS[key];
          if (opened?.key === key) return <OpenLine {...props} key={key} opened={opened} row={row} />;
          // A line that means nothing any more follows the one that made it so, and is brought back there.
          const live = when?.(terms) !== false;
          const mine = live && edit.kind !== "fixed" && mayChange(key, role, base ?? terms);
          return (
            <LetterLine
              end={(
                <>
                  {mine && !gone ? <button className="link" id={`change-${key}`} onClick={() => open(key)} type="button">{value ? "Change" : "Add"}<span className="visually-hidden"> {nameOf(key)}</span></button> : null}
                  {mine && changed && base ? (
                    <button className="link" id={gone ? `change-${key}` : undefined} onClick={() => goOnAt(key, () => onTerms(undone(base, terms, key)))} type="button">Undo<span className="visually-hidden"> {nameOf(key)}</span></button>
                  ) : null}
                </>
              )}
              key={key}
              row={row}
            >
              {edit.kind === "fixed" ? <span className="meta">{hintFor(key, role)}</span> : null}
              {Object.entries(errors[key] ?? {}).map(([field, message]) => <span className="field-error" key={field}><Icon name="info" size={16} />{message}</span>)}
            </LetterLine>
          );
        })}
      </LetterLines>
      {addable.length ? (
        <div className={styles.more}>
          {addable.map((key) => <button className="button ghost sm" id={`change-${key}`} key={key} onClick={() => open(key)} type="button"><Icon name="plus" size={16} />{key === "hoaDocuments" && isMoot(key, terms) ? "HOA fees" : LOI_FIELDS[key].label}</button>)}
        </div>
      ) : null}
    </>
  );
}

/** What was pressed goes away with the change. The keyboard goes on at the line, or at the button that brings it back. */
function goOnAt(key: LoiKey, change: () => void) {
  flushSync(change);
  document.getElementById(`change-${key}`)?.focus();
}

/** What can be typed into, ticked or chosen, beginning with an answer that is given already. */
const FIRST = "input:checked, input:not([type=radio]):not([type=hidden]), select, textarea, .chip";

function OpenLine({ about, base, errors, onOpen, onTerms, opened, row: { key, label, was }, terms }: LinesProps & { opened: Opened; row: LoiRow }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>(FIRST) ?? ref.current?.querySelector<HTMLElement>("input, button");
    first?.focus();
    // As after the Tab key: what is typed takes the place of what was there. A text goes on where it ended.
    if (first instanceof HTMLInputElement) first.select();
    else if (first instanceof HTMLTextAreaElement) first.setSelectionRange(first.value.length, first.value.length);
    // The rest of it too, down to its buttons.
    ref.current?.closest(`.${styles.open}`)?.scrollIntoView({ block: "nearest" });
  }, []);

  const close = () => goOnAt(key, () => onOpen(null));
  const done = () => { if (!askAgain(ref.current)) close(); };
  // Only this line: they can have changed the price or another one meanwhile.
  const cancel = () => { onTerms(undone(opened.terms, terms, key)); close(); };
  const remove = () => { onTerms({ ...terms, [key]: EMPTY_TERMS[key] }); close(); };

  return (
    <div className={styles.open} id={`line-${key}`}>
      <dt id={id}>{label}{was ? <span className="meta">Before: {was}</span> : null}</dt>
      <dd>
        {/* No form of its own: in the steps it stands inside one. */}
        <div
          aria-labelledby={id}
          className={styles.editor}
          onKeyDown={(event) => {
            const enter = event.key === "Enter" && event.target instanceof HTMLInputElement;
            if (event.defaultPrevented || event.nativeEvent.isComposing || (!enter && event.key !== "Escape")) return;
            event.preventDefault();
            event.stopPropagation();
            // A written text is not lost to one key. Taking it back needs the button.
            if (enter || event.target instanceof HTMLTextAreaElement) done();
            else cancel();
          }}
          ref={ref}
          role="group"
        >
          <EditLine about={about} bare base={base} errors={errors[key]} field={key} onTerms={onTerms} opened={opened.terms} terms={terms} />
          <div className={styles.foot}>
            <button className="button secondary sm" onClick={done} type="button">Done</button>
            <button className="button ghost sm" onClick={cancel} type="button">Cancel</button>
            {canGo(key, opened.terms) ? <button className="button ghost sm" onClick={remove} type="button">Remove</button> : null}
          </div>
        </div>
      </dd>
    </div>
  );
}

/**
 * Goes back to something typed that nobody can read, which then says so. False when there is no such thing, or with
 * `once` when that has been said already: whoever leaves all the same may.
 */
export function askAgain(root: HTMLElement | null, { once = false } = {}) {
  const field = root?.querySelector<HTMLInputElement>("[data-unread]");
  if (!field || (once && field.dataset.asked === field.value)) return false;
  field.dataset.asked = field.value;
  field.blur();
  field.focus();
  return true;
}
