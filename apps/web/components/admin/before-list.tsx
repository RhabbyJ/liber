import type { ReactNode } from "react";
import styles from "./before-list.module.css";

export type Before = { id: string; note?: ReactNode; what: ReactNode };

/** What happened before, newest first: one line each, and below it the words that went with it. */
export function BeforeList({ list, more = 0 }: { list: Before[]; more?: number }) {
  return (
    <>
      <ul className={styles.list}>
        {list.map(({ id, note, what }) => <li key={id}><p>{what}</p>{note ? <p className="soft">{note}</p> : null}</li>)}
      </ul>
      {more ? <p className="soft">And {more} more.</p> : null}
    </>
  );
}
