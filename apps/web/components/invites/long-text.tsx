"use client";

import { useId, useState } from "react";
import styles from "./long-text.module.css";

/** Lines of about this many letters, and so many of them, before the rest waits behind a press. */
const [LETTERS, LINES] = [60, 9];

/** What somebody wrote, with their line breaks. A long text shows its beginning and "Read more". */
export function LongText({ text }: { text: string }) {
  const id = useId();
  const [isWhole, setWhole] = useState(false);
  const lines = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / LETTERS)), 0);
  if (lines < LINES) return <p className={styles.text}>{text}</p>;
  return (
    <div>
      <p className={styles.text} data-short={isWhole ? undefined : ""} id={id}>{text}</p>
      <button aria-controls={id} aria-expanded={isWhole} className={`link ${styles.more}`} onClick={() => setWhole(!isWhole)} type="button">{isWhole ? "Show less" : "Read more"}</button>
    </div>
  );
}
