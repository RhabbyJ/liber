import { DetailBar } from "../ui/overlay";
import { Skeleton } from "../ui/feedback";
import { Page } from "../ui/page";
import { BarSkeleton } from "./bar-skeleton";
import styles from "./case-skeleton.module.css";

/** A case while it loads, with the way back already working. Two papers are those of a home, which has its photo at the top. */
export function CaseSkeleton({ papers }: { papers: 1 | 2 }) {
  return (
    <Page width="wide">
      <DetailBar back={{ href: "/admin", label: "Desk" }} />
      <div aria-busy="true" role="status">
        <span className="visually-hidden">Loading</span>
        <div className={styles.head}>{papers === 2 ? <Skeleton height={72} width={96} /> : null}<div className="stack tight"><Skeleton height={28} width="min(380px, 50vw)" /><Skeleton height={20} width="min(260px, 40vw)" /></div></div>
        <div className={styles.papers} data-papers={papers}>{Array.from({ length: 2 }, (_, index) => <Skeleton card height="100%" key={index} />)}</div>
      </div>
      <BarSkeleton always />
    </Page>
  );
}
