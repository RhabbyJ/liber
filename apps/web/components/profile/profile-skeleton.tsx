import { Skeleton } from "../ui/feedback";
import styles from "./my-profile.module.css";

/** The shape of a published profile: most visits are to one. */
export function ProfileSkeleton() {
  return (
    <div aria-busy="true" className="page wide" role="status">
      <span className="visually-hidden">Loading</span>
      <div className="stack loose">
        <Skeleton height={40} width="min(240px, 60%)" />
        <div className={styles.columns}>
          <aside className={styles.rail}><div className={styles.block}><Skeleton height={24} width="70%" /><Skeleton height={16} width="90%" /></div><div className={styles.block}><Skeleton height={24} width="80%" /></div></aside>
          <div className={styles.view}>
            <Skeleton height={20} width={110} />
            <div className="stack"><Skeleton card height={261} /><Skeleton card height={400} /><Skeleton card height={300} /></div>
          </div>
        </div>
      </div>
    </div>
  );
}
