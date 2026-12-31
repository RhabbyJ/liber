import { AdminTabs } from "../../../components/admin/admin-tabs";
import { Skeleton } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";

/** As the page is when nothing is wrong. */
export default function Loading() {
  return (
    <Page tabs={<AdminTabs current="health" />} title="Admin" width="wide">
      <div aria-busy="true" role="status">
        <span className="visually-hidden">Loading</span>
        <section className="section"><Skeleton height={28} width={220} /><Skeleton card height={300} /></section>
      </div>
    </Page>
  );
}
