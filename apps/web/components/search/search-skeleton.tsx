import { CountyDrawing } from "../map/county-drawing";
import map from "../map/demand-map.module.css";
import { Skeleton } from "../ui/feedback";
import results from "./results.module.css";
import styles from "./search-page.module.css";
import toolbar from "./toolbar.module.css";

/** The page while its first answer is on the way, with everything in its place. */
export function SearchSkeleton() {
  return (
    <div aria-busy="true" className={styles.page} data-fixed-page="" data-view="list">
      <div className={toolbar.bar}>
        <div className={toolbar.row}>
          <div className={toolbar.place}><Skeleton height={44} width="100%" /></div>
          <div className={`side-scroll ${toolbar.filters}`}>{[89, 150, 134, 90].map((width) => <Skeleton height={44} key={width} width={width} />)}</div>
        </div>
      </div>
      <div className={styles.list}>
        <div className={results.list}>
          <p className="visually-hidden" role="status">Loading buyers</p>
          <div className={results.head}><Skeleton height={32} width="min(360px, 80%)" /><div className={results.under}><Skeleton height={20} width={96} /></div></div>
          <CardsSkeleton />
        </div>
      </div>
      <div className={styles.map}><div className={map.map}><CountyDrawing /></div></div>
    </div>
  );
}

export function CardsSkeleton({ cards = 6 }: { cards?: number }) {
  return <div className={results.cards}>{Array.from({ length: cards }, (_, index) => <Skeleton card height={264} key={index} />)}</div>;
}
