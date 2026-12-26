import { Skeleton } from "../ui/feedback";
import { BuyerBar } from "./buyer-bar";
import styles from "./buyer-page.module.css";

/**
 * A buyer's page in grey, with the way back already working. Every page loads this with its frame (shell/overlay-frame.tsx),
 * so it has to stay light.
 */
export function BuyerSkeleton() {
  return (
    <div aria-busy="true" className="page wide" role="status">
      <BuyerBar />
      <span className="visually-hidden">Loading</span>
      <div className={styles.columns}>
        <section className="section">
          <div className={styles.lines}>
            <div className={styles.who}><Skeleton height={64} radius="50%" width={64} /><Skeleton height={44} width={150} /></div>
            <Skeleton height={36} width="min(340px, 90%)" />
            <Skeleton height={20} width="min(200px, 55%)" />
            <Skeleton height={20} width="min(260px, 70%)" />
          </div>
        </section>
        <div className={styles.rail}>
          <div className="card"><Skeleton height={72} /><Skeleton height={24} width="60%" /><Skeleton height={44} /></div>
          <div className="card"><Skeleton height={72} /></div>
        </div>
        <section className="section">
          <Skeleton height={24} width={240} />
          {Array.from({ length: 6 }, (_, index) => <Skeleton height={24} key={index} />)}
        </section>
      </div>
    </div>
  );
}
