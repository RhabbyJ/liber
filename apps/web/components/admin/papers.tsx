"use client";

import { useState, type ReactNode } from "react";
import styles from "./papers.module.css";

/**
 * The documents of a case. Once it is decided they stay shut until somebody asks for them, because every reading is
 * written down as one. Whoever has them open keeps them open while they decide.
 */
export function Papers({ children, count = 1, shut }: { children: ReactNode; count?: number; shut: boolean }) {
  const [open, setOpen] = useState(!shut);
  if (!shut && !open) setOpen(true);
  return open ? children : <div className={styles.shut}><button className="button secondary" onClick={() => setOpen(true)} type="button">Show the {count > 1 ? "documents" : "document"}</button></div>;
}
