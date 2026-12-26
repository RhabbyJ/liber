import { Skeleton } from "../ui/feedback";
import { ComposeBar } from "./compose-bar";
import styles from "./compose-skeleton.module.css";
import compose from "./new-invite.module.css";

/**
 * Writing an invite, while the buyer and the homes load. Every page loads this with its frame (shell/overlay-frame.tsx),
 * so it has to stay light.
 */
export function ComposeSkeleton() {
  return (
    <div aria-busy="true" className="page wide" role="status">
      <ComposeBar />
      <span className="visually-hidden">Loading</span>
      <div className={compose.head}><Skeleton height={56} width="min(420px, 90%)" /></div>
      <div className="split">
        <div className="stack loose">
          <div className={styles.part}><Skeleton height={28} width={140} /><Skeleton card height={300} /></div>
          <div className={styles.part}><Skeleton height={28} width={160} /><Skeleton height={190} /></div>
        </div>
        <div className={`rail ${styles.rail}`}><Skeleton card height={590} /></div>
      </div>
    </div>
  );
}
