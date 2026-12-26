import { BarSkeleton } from "../../../../components/admin/bar-skeleton";
import { Skeleton } from "../../../../components/ui/feedback";
import { DetailBar } from "../../../../components/ui/overlay";
import { Page } from "../../../../components/ui/page";

export default function Loading() {
  return (
    <Page width="wide">
      <DetailBar back={{ href: "/admin/people", label: "People" }} />
      <div aria-busy="true" className="stack loose" role="status">
        <span className="visually-hidden">Loading</span>
        <div className="cluster"><Skeleton height={64} radius={32} width={64} /><div className="stack tight"><Skeleton height={28} width={220} /><Skeleton height={20} width={180} /></div></div>
        <div className="split"><Skeleton card height={420} /><Skeleton card height={200} /></div>
      </div>
      <BarSkeleton />
    </Page>
  );
}
