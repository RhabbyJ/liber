import type { Metadata } from "next";
import { ChooseHomes, CompareHomes } from "../../../../components/invites/compare-homes";
import { LiveRefresh } from "../../../../components/invites/live-refresh";
import { idsIn, MOST_COMPARED } from "../../../../components/saved/saved-address";
import { Page } from "../../../../components/ui/page";
import { comparableInvites } from "../../../../server/invites/compare";
import { requireSessionRole } from "../../../../server/session";

export const metadata: Metadata = { title: "Compare homes" };

export default async function CompareInvitesPage({ searchParams }: { searchParams: Promise<{ ids?: string | string[] }> }) {
  const [user, { ids }, asOf] = [await requireSessionRole("BUYER", "/buyer/invites/compare"), await searchParams, new Date().toISOString()];
  const invites = await comparableInvites(user.id, idsIn(typeof ids === "string" ? ids : null).slice(0, MOST_COMPARED));
  const ends = invites.flatMap(({ state }) => (state.kind === "waiting" ? [state.replyBy] : [])).sort();
  return (
    <Page actions={<ChooseHomes invites={invites} />} back={{ href: "/buyer/invites", label: "Invites" }} title="Compare homes" width="wide">
      <LiveRefresh asOf={asOf} until={ends[0]} />
      <CompareHomes invites={invites} />
    </Page>
  );
}
