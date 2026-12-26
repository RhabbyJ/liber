import type { ReactNode } from "react";
import { Skeleton } from "../ui/feedback";
import start from "./add-home.module.css";
import card from "./home-card.module.css";
import styles from "./home-page.module.css";

/** A page on its way, with everything where it will stand. */
function Coming({ back = false, children, wide = false }: { back?: boolean; children: ReactNode; wide?: boolean }) {
  return (
    <div aria-busy="true" className={`page${wide ? " wide" : ""}`} role="status">
      <span className="visually-hidden">Loading</span>
      {back ? <div className={styles.back}><Skeleton height={16} width={90} /></div> : null}
      {children}
    </div>
  );
}

const Line = ({ high = 16, wide }: { high?: number; wide: number | string }) => <Skeleton height={high} width={wide} />;

/** The list of a seller's homes. Most have one or two. */
export function HomesSkeleton() {
  return (
    <Coming wide>
      <div className="page-head"><Line high={36} wide={180} /><Line high={44} wide={130} /></div>
      <div className={card.list}>
        {[0, 1].map((key) => (
          <div className={card.card} key={key}>
            <div className={card.photo}><Skeleton height="100%" radius={0} /></div>
            <div className={card.text}><Line high={28} wide={130} /><Line wide={190} /><Line wide={160} /><Line wide={120} /><Line high={44} wide="100%" /></div>
          </div>
        ))}
      </div>
    </Coming>
  );
}

/** Adding a home. */
export function HomeStartSkeleton() {
  return (
    <Coming back wide>
      <div className={start.start}>
        <div className={start.words}><Line high={36} wide={200} /><Line wide="min(460px, 100%)" /><div><Line high={56} wide="min(560px, 100%)" /></div></div>
        <div className={start.picture}><Skeleton height="100%" radius={0} /></div>
      </div>
    </Coming>
  );
}

/** The page of one home. */
export function HomePageSkeleton() {
  return (
    <Coming back wide>
      <div className="page-head"><div className="page-head-text"><div className="stack tight"><Line high={36} wide="min(360px, 100%)" /><Line wide={160} /></div></div><Line high={44} wide={180} /></div>
      <div className={styles.columns}>
        <aside className={styles.rail}><Skeleton card height="var(--rail)" /></aside>
        <div className={`section ${styles.parts}`}>
          <Line high={24} wide={100} />
          <Skeleton height={76} />
          <div className={styles.fields}>{Array.from({ length: 8 }, (_, index) => <Skeleton height={68} key={index} />)}</div>
        </div>
      </div>
    </Coming>
  );
}

/** A home as a buyer sees it. */
export function PreviewSkeleton() {
  return (
    <Coming back wide>
      <div className="stack loose">
        <Skeleton height="clamp(210px, 34vw, 440px)" radius="var(--r-lg)" />
        <div className="section"><Line high={36} wide="min(220px, 60%)" /><Line wide="min(320px, 90%)" /></div>
      </div>
    </Coming>
  );
}
