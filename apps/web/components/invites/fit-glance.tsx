"use client";

import { useId, useState } from "react";
import { worstFirst, type MatchLine } from "../../lib/match";
import { MatchList } from "../home/match-list";
import styles from "./fit-glance.module.css";
import { FitMarks } from "./fit-marks";

/**
 * What does not fit, in a line of marks. How much does is said beside the home already, and the numbers are one press
 * away: the seller has usually seen them on the buyer's page.
 */
export function FitGlance({ lines, name }: { lines: MatchLine[]; name: string }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (!lines.length) return null;
  const sorted = worstFirst(lines);
  const not = sorted.filter(({ result }) => result === "misses" || result === "unknown");
  return (
    <div className={styles.fit}>
      {open || !not.length ? null : <FitMarks className={styles.marks} label={`Where this home doesn't fit ${name}'s wishes`} lines={not} />}
      {open ? <div className={styles.list} id={listId}><MatchList lines={sorted} reader="SELLER" /></div> : null}
      <button aria-controls={open ? listId : undefined} aria-expanded={open} className="link alone" onClick={() => setOpen(!open)} type="button">{open ? "Show less" : "Compare"}</button>
    </div>
  );
}
