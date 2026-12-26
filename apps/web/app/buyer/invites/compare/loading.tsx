import { CompareSkeleton } from "../../../../components/saved/skeletons";
import { Page } from "../../../../components/ui/page";

export default function CompareInvitesLoading() {
  return <Page back={{ href: "/buyer/invites", label: "Invites" }} title="Compare homes" width="wide"><CompareSkeleton photos /></Page>;
}
