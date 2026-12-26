import { TourListSkeleton } from "../../components/messaging/tour-list";
import { Page } from "../../components/ui/page";

export default function ToursLoading() { return <Page title="Tours" width="wide"><TourListSkeleton /></Page>; }
