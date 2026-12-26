import type { ReactNode } from "react";
import styles from "./message-page.module.css";

/** One calm message with the way on, for a page that has nothing else to show. */
export function MessagePage({ action, children, live = false, picture, title }: {
  /** The one button that leads on. */
  action: ReactNode;
  children?: ReactNode;
  /** It took the place of a page somebody was on, so it is read out. */
  live?: boolean;
  picture?: ReactNode;
  title: string;
}) {
  return (
    <div className={`page narrow ${styles.page}`} role={live ? "alert" : undefined}>
      {picture ? <div className={styles.picture}>{picture}</div> : null}
      <h1>{title}</h1>
      <div className={styles.text}>{children}</div>
      {action}
    </div>
  );
}
