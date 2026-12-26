import { Skeleton } from "../ui/feedback";
import styles from "./letter.module.css";

/** The shape of a letter while it loads: its head, the money beside it, and its lines. */
export function WriterSkeleton() {
  return (
    <div aria-busy="true" className={styles.desk} role="status">
      <span className="visually-hidden">Loading</span>
      <div className={`section ${styles.head}`}>
        <div className="stack tight"><Skeleton height={24} width="min(260px, 70%)" /><Skeleton height={40} width="min(240px, 60%)" /><Skeleton height={24} width="min(400px, 90%)" /></div>
        <Skeleton height={54} width="min(320px, 80%)" />
      </div>
      <div className={styles.rail}><Skeleton card height={320} /></div>
      <div className={styles.body}><div className="section">{Array.from({ length: 7 }, (_, index) => <Skeleton height={36} key={index} />)}</div></div>
    </div>
  );
}
