import { Page } from "../../../components/ui/page";
import { CompareSkeleton } from "../../../components/saved/skeletons";

export default function LoadingComparison() {
  return <Page back={{ href: "/saved", label: "Saved" }} title="Compare buyers" width="wide"><CompareSkeleton /></Page>;
}
