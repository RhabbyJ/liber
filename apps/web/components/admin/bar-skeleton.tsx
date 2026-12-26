"use client";

import { useSearchParams } from "next/navigation";
import { Skeleton } from "../ui/feedback";
import styles from "./decision-bar.module.css";

/**
 * Where the decision will be. From one case to the next the bar stays in its place, and so does the message above it.
 * A person waits for a decision only when opened from the desk: `always` is for every other case.
 */
export function BarSkeleton({ always = false }: { always?: boolean }) {
  const fromDesk = useSearchParams().has("show");
  return always || fromDesk ? (
    <div className={`action-bar ${styles.bar}`}>
      <div className={styles.note}><Skeleton height={20} width="min(320px, 80%)" /></div>
      <div className={styles.buttons}><Skeleton height={44} /><Skeleton height={44} /></div>
    </div>
  ) : null;
}
