import { NotificationBar } from "../../components/notifications/feed";
import { Skeleton } from "../../components/ui/feedback";
import { Page } from "../../components/ui/page";

/** One day of the list. The tabs above it work already. */
export default function Loading() {
  return (
    <Page tabs={<NotificationBar />} title="Notifications" width="narrow">
      <div aria-busy="true" className="stack tight" role="status">
        <span className="visually-hidden">Loading</span>
        <Skeleton height={20} width={48} />
        <Skeleton card height={560} />
      </div>
    </Page>
  );
}
