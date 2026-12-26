import type { CSSProperties } from "react";
import { Skeleton } from "../ui/feedback";
import styles from "./buyer-grid.module.css";
import compareStyles from "./compare-buyers.module.css";
import tableStyles from "./compare-table.module.css";
import listStyles from "./hidden-buyers.module.css";

/** What the grid of saved buyers looks like before it is there. */
export function SavedBuyersSkeleton() {
  return (
    <div aria-busy="true" role="status">
      <span className="visually-hidden">Loading</span>
      <div className={styles.head}><Skeleton height={24} width={88} /><Skeleton height={44} width={240} /></div>
      <div className={styles.grid}>
        {Array.from({ length: 6 }, (_, index) => <div className={styles.waiting} key={index}><Skeleton card height={300} /></div>)}
      </div>
    </div>
  );
}

/** The same for the viewed ones, under the day they were opened. */
export function ViewedBuyersSkeleton() {
  return (
    <div aria-busy="true" role="status">
      <span className="visually-hidden">Loading</span>
      <div className={styles.head}><Skeleton height={24} width={88} /></div>
      <Skeleton height={28} width={80} />
      <div className={styles.grid} style={{ marginTop: 12 }}>
        {Array.from({ length: 6 }, (_, index) => <div className={styles.waiting} key={index}><Skeleton card height={300} /></div>)}
      </div>
    </div>
  );
}

/** The same for the plain lists. */
export function RowsSkeleton() {
  return (
    <div aria-busy="true" className={`stack ${listStyles.list}`} role="status">
      <span className="visually-hidden">Loading</span>
      <Skeleton height={24} width="min(300px, 80%)" />
      <Skeleton card height={330} />
    </div>
  );
}

/** Three side by side: their names, and what there is to say about them line by line. Homes have `photos`, and nothing to choose above. */
export function CompareSkeleton({ photos = false }: { photos?: boolean }) {
  const three = (height: number, width: string) => [0, 1, 2].map((index) => <Skeleton height={height} key={index} width={width} />);
  return (
    <div aria-busy="true" className={compareStyles.compare} role="status">
      <span className="visually-hidden">Loading</span>
      {photos ? null : <Skeleton height={44} width="min(320px, 100%)" />}
      <div className={tableStyles.table} style={{ "--count": 3 } as CSSProperties}>
        <div className={tableStyles.waiting}><span />{three(76, "80%")}</div>
        {photos ? <div className={tableStyles.waiting}><span />{three(110, "92%")}</div> : null}
        {Array.from({ length: 9 }, (_, index) => <div className={tableStyles.waiting} key={index}><Skeleton height={20} width="96px" />{three(20, "64%")}</div>)}
      </div>
    </div>
  );
}
