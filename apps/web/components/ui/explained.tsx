"use client";

import type { ReactNode } from "react";
import styles from "./explained.module.css";
import { Popover } from "./popover";

/** A word that says more when it is pressed: what a badge rests on, or what a line of a letter means. `label` names what opens. */
export function Explained({ children, className = "", label, text }: { children: ReactNode; className?: string; label: string; text: ReactNode }) {
  return (
    <Popover className={styles.panel} label={label} rootClassName={styles.root} trigger={(props) => <button {...props} className={`${styles.word} ${className}`}>{children}</button>}>
      {() => text}
    </Popover>
  );
}
