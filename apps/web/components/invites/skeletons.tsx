import { DetailBar } from "../ui/overlay";
import { Skeleton } from "../ui/feedback";
import { Page } from "../ui/page";
import home from "./invited-home.module.css";
import styles from "./skeletons.module.css";

/** A buyer's list while it loads: its parts, then large cards. */
export function ReceivedSkeleton() {
  return (
    <Page title="Invites" width="wide">
      <div aria-busy="true" className="stack" role="status">
        <span className="visually-hidden">Loading</span>
        <Skeleton height={44} radius="var(--r-md)" width="min(280px, 100%)" />
        <div className={styles.card}><Skeleton card height="100%" /></div>
        <div className={styles.card}><Skeleton card height="100%" /></div>
      </div>
    </Page>
  );
}

/** A seller's list while it loads: its parts, then rows. */
export function SentSkeleton() {
  return (
    <Page title="Invites" width="wide">
      <div aria-busy="true" className="stack" role="status">
        <span className="visually-hidden">Loading</span>
        <Skeleton height={44} radius="var(--r-md)" width="min(280px, 100%)" />
        <div className={styles.rows}><Skeleton card height="100%" /></div>
      </div>
    </Page>
  );
}

/** The page of one invite while it loads, with the way back already working. */
export function InviteSkeleton() {
  return (
    <Page width="wide">
      <DetailBar back={{ href: "/buyer/invites", label: "Invites" }} />
      <div aria-busy="true" className={home.room} role="status">
        <span className="visually-hidden">Loading</span>
        <div className={home.home} data-aside="">
          <div className={home.gallery}><div className={styles.photos}><Skeleton height="100%" radius="var(--r-lg)" /></div></div>
          <div className={`section ${home.head}`}>
            <Skeleton height={36} width="min(200px, 60%)" />
            <Skeleton height={24} width="min(360px, 90%)" />
          </div>
          <div className={home.aside}><div className="card"><Skeleton height={44} width="70%" /><Skeleton height={96} /><Skeleton height={44} /><Skeleton height={44} /></div></div>
          <div className={home.body}><div className="section">{Array.from({ length: 6 }, (_, index) => <Skeleton height={36} key={index} />)}</div></div>
        </div>
      </div>
    </Page>
  );
}
