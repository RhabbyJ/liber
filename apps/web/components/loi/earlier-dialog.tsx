"use client";

import { useEffect, useState } from "react";
import { deadline } from "../../lib/deadline";
import { date } from "../../lib/format";
import { currentPerson, PERSON_HEADER } from "../../lib/whose-tab";
import type { EarlierLetter } from "../../server/loi/earlier";
import { Dialog, DialogBody } from "../ui/dialog";
import { Alert, Skeleton } from "../ui/feedback";
import styles from "./earlier.module.css";
import type { LoiRow } from "./fields";

/** More would be the whole letter once again. */
const LINES = 4;

/** Somebody's own letters, the newest first, each with what it would change here. One press takes that. */
export function EarlierDialog({ letterId, linesOf, onClose, onTake }: {
  letterId: string;
  linesOf: (letter: EarlierLetter) => LoiRow[];
  onClose: () => void;
  onTake: (letter: EarlierLetter) => void;
}) {
  const [found, setFound] = useState<{ letters: EarlierLetter[]; more: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    const leaving = new AbortController();
    fetch(`/api/loi/negotiations/${letterId}/earlier`, { headers: { [PERSON_HEADER]: currentPerson() }, signal: deadline(15_000, leaving.signal) })
      .then((answer) => (answer.ok ? answer.json() : Promise.reject(new Error(`${answer.status}`))))
      .then(setFound)
      .catch(() => { if (!leaving.signal.aborted) setFailed(true); });
    return () => leaving.abort();
  }, [letterId, tries]);

  const again = <button className="link" onClick={() => { setFailed(false); setTries(tries + 1); }} type="button">Try again</button>;
  const letters = found?.letters.map((letter) => ({ letter, lines: linesOf(letter) })).filter(({ lines }) => lines.length);
  return (
    <Dialog onClose={onClose} open title="Terms from an earlier letter">
      <DialogBody>
        <p className="soft">Price, financing, names and quotes stay as they are here.</p>
        {failed ? <Alert action={again} live tone="bad">Your letters could not be loaded.</Alert> : letters ? (
          <>
            {letters.length ? (
              <ul className="rows">
                {letters.map(({ letter, lines }) => (
                  <li key={letter.id}>
                    <button className={styles.letter} onClick={() => onTake(letter)} type="button">
                      <strong>{letter.home}</strong>
                      <span className="meta">To {letter.to}, {date(letter.sentAt)}</span>
                      {lines.slice(0, lines.length > LINES ? LINES - 1 : LINES).map(({ key, label, value }) => <span className={styles.term} key={key}><span className="soft">{label}</span> {value}</span>)}
                      {lines.length > LINES ? <span className="soft">and {lines.length - LINES + 1} more</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p>Your earlier letters say the same as this one.</p>}
            {found!.more ? <p className="meta">These are your last {found!.letters.length} letters.</p> : null}
          </>
        ) : <div aria-busy="true"><Skeleton height={100} /></div>}
      </DialogBody>
    </Dialog>
  );
}
