import { AdminTabs } from "../../../../components/admin/admin-tabs";
import { ListSkeleton } from "../../../../components/admin/list-skeleton";
import { Page } from "../../../../components/ui/page";

export default function Loading() {
  return <Page tabs={<AdminTabs current="people" />} title="Admin" width="wide"><ListSkeleton /></Page>;
}
