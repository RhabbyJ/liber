"use client";

import { changedKeys, reusableTerms, sameValue, type LoiKey, type LoiRole, type LoiTerms } from "@liber/validators/src/loi-terms";
import { useState } from "react";
import { listOf } from "../../lib/format";
import type { EarlierLetter } from "../../server/loi/earlier";
import { Icon } from "../icon";
import { EarlierDialog } from "./earlier-dialog";
import styles from "./earlier.module.css";
import { LOI_KEYS, nameOf, readLetter } from "./fields";
import { proposalOf } from "./proposal";
import type { Draft } from "./use-draft";

/** What was taken from an earlier letter, and what stood there before. */
type Taken = { after: LoiTerms; before: LoiTerms; home: string; keys: LoiKey[] };

/** For somebody who has sent a letter before: its usual terms again, as changes like any others. */
export function Earlier({ base, draft, letterId, role }: { base: LoiTerms | null; draft: Draft; letterId: string; role: LoiRole }) {
  const [open, setOpen] = useState(false);
  const [taken, setTaken] = useState<Taken | null>(null);
  const before = proposalOf(base, draft.terms, role);
  const withTerms = ({ terms }: EarlierLetter) => proposalOf(base, reusableTerms(terms, before), role);

  function take(letter: EarlierLetter) {
    setOpen(false);
    const after = withTerms(letter);
    const changed = changedKeys(before, after);
    draft.change(after);
    setTaken({ after, before, home: letter.home, keys: LOI_KEYS.filter((key) => changed.includes(key)) });
  }

  /** What somebody has changed again since then is theirs, and stays. */
  function giveBack({ after, before: earlier, keys }: Taken) {
    draft.change(Object.assign({ ...draft.terms }, ...keys.filter((key) => sameValue(draft.terms[key], after[key])).map((key) => ({ [key]: earlier[key] }))) as LoiTerms);
    setTaken(null);
  }

  return (
    <div className={styles.earlier}>
      <button aria-haspopup="dialog" className="button ghost sm" onClick={() => setOpen(true)} type="button"><Icon name="doc" size={16} />Use terms from an earlier letter</button>
      <div aria-live="polite">
        {taken ? <p>Taken from {taken.home}: {namesOf(taken.keys)}. <button className="link" onClick={() => giveBack(taken)} type="button">Undo</button></p> : null}
      </div>
      {open ? (
        <EarlierDialog
          letterId={letterId} linesOf={(letter) => readLetter(withTerms(letter), before, role).flatMap(({ rows }) => rows).filter(({ changed }) => changed)}
          onClose={() => setOpen(false)} onTake={take}
        />
      ) : null}
    </div>
  );
}

const namesOf = (keys: LoiKey[]) => listOf(keys.length > 6 ? [...keys.slice(0, 5).map(nameOf), `${keys.length - 5} more`] : keys.map(nameOf));
