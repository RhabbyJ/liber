import type { ReactNode } from "react";
import styles from "./skip-to.module.css";

/** For the keyboard, from 1008px on: past all the cards to the map, and back. Seen only while it has the focus. */
export function SkipTo({ children, id }: { children: ReactNode; id: string }) {
  return (
    <a
      className={`skip-link ${styles.skip}`}
      href={`#${id}`}
      // The address says what is searched for, and nothing else.
      onClick={(event) => { event.preventDefault(); document.getElementById(id)?.focus(); }}
    >
      {children}
    </a>
  );
}
