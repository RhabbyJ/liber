import { AdminTabs } from "../../../components/admin/admin-tabs";
import { Skeleton } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";
import styles from "./desk.module.css";
import { NumbersSkeleton } from "./skeletons";

export default function Loading() {
  return (
    <Page tabs={<AdminTabs current="desk" />} title="Admin" width="wide">
      <div className="split">
        <div className={styles.queue}>
          <Skeleton height={28} width={260} />
          <Skeleton height={44} width="min(420px, 100%)" />
          <Skeleton card height={520} />
        </div>
        <div className="rail card"><h2>How it goes</h2><NumbersSkeleton /></div>
      </div>
    </Page>
  );
}
