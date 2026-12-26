import { AdminTabs } from "../../../components/admin/admin-tabs";
import { Skeleton } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";
import styles from "./health.module.css";

/** As the page is when nothing is wrong. */
export default function Loading() {
  return (
    <Page tabs={<AdminTabs current="health" />} title="Admin" width="wide">
      <div aria-busy="true" role="status">
        <span className="visually-hidden">Loading</span>
        <div className={styles.summary}><Skeleton height={24} width={180} /></div>
        <section className="section"><h2>Emails</h2><Skeleton height={52} width="min(480px, 100%)" /></section>
        <section className="section"><h2>Jobs</h2><div className="stack">{Array.from({ length: 9 }, (_, index) => <Skeleton height={44} key={index} />)}</div></section>
      </div>
    </Page>
  );
}
