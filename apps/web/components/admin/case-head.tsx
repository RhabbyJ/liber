import type { ReactNode } from "react";
import styles from "./case-head.module.css";

/** What a case is about, in one row: picture, title and facts, and the person at the right. */
export function CaseHead({ children, picture, side, title }: { children?: ReactNode; picture?: ReactNode; side?: ReactNode; title: string }) {
  return (
    <header className={styles.head}>
      <div className={styles.what}>
        {picture}
        <div>
          <h1>{title}</h1>
          {children}
        </div>
      </div>
      {side}
    </header>
  );
}
