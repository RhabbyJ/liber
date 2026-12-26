import type { ReactNode } from "react";
import styles from "./account.module.css";

/** Settings that belong together, with their name beside them. */
export function SettingGroup({ children, id, title }: { children: ReactNode; id: string; title: string }) {
  return (
    <section aria-labelledby={`${id}-title`} className={styles.group} id={id}>
      <h2 id={`${id}-title`}>{title}</h2>
      {children}
    </section>
  );
}

/** One thing about the account: what it is now, and the way to change it. */
export function Setting({ action, children, label }: { action?: ReactNode; children?: ReactNode; label: string }) {
  return (
    <li className="row">
      <div className="row-text"><strong>{label}</strong>{children}</div>
      {action}
    </li>
  );
}
