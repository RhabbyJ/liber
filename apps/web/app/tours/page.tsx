import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Start } from "../../components/messaging/start";
import { TourList } from "../../components/messaging/tour-list";
import { Empty } from "../../components/ui/feedback";
import { Page } from "../../components/ui/page";
import { featureOn } from "../../server/features";
import { hasChats } from "../../server/messaging/chats";
import { requireUser } from "../../server/session";
import { myTours } from "../../server/tours/list";

export const metadata: Metadata = { title: "Tours" };

const STEP = 10;

/** Everything somebody has planned to see or to show, what waits for an answer, and where they have been. */
export default async function ToursPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser("/tours");
  if (!featureOn("MESSAGING", user.id)) notFound();
  const past = Math.max(Math.trunc(Number((await searchParams).past)) || STEP, STEP);
  const [page, mayAsk] = await Promise.all([myTours(user.id, past), hasChats(user.id)]);
  return (
    <Page title="Tours" width="wide">
      <TourList moreHref={`/tours?past=${past + STEP}`} page={page}>
        {mayAsk ? (
          <Empty actions={<Link className="button" href="/messages">Open messages</Link>} icon="calendar" title="No tours yet">
            Suggest times in any open chat. Once the other person picks one, the tour shows up here.
          </Empty>
        ) : <Start icon="calendar" title="No tours yet" user={user} />}
      </TourList>
    </Page>
  );
}
