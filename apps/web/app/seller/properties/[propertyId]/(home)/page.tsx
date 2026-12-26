import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { InvitedHome } from "../../../../../components/invites/invited-home";
import { LiveRefresh } from "../../../../../components/invites/live-refresh";
import { DetailBar } from "../../../../../components/ui/overlay";
import { Page } from "../../../../../components/ui/page";
import { homeHref } from "../../../../../lib/property-steps";
import { homePage } from "../../../../../server/homes/page";
import { requireSessionRole } from "../../../../../server/session";

type Route = PageProps<"/seller/properties/[propertyId]">;

const load = cache(async (propertyId: string) => {
  const user = await requireSessionRole("SELLER", `/seller/properties/${encodeURIComponent(propertyId)}`);
  return homePage(user, propertyId);
});

export async function generateMetadata({ params }: Route): Promise<Metadata> {
  const home = await load((await params).propertyId);
  return { title: home ? `${home.facts.name}, preview` : "Home" };
}

/** The seller's own home the way somebody they invite sees it. */
export default async function PreviewPage({ params }: Route) {
  const home = await load((await params).propertyId);
  if (!home) notFound();
  const { access, facts, ownership, status } = home;
  // There is nothing to edit then: its own page shows the same, and says why.
  if (status.kind === "ARCHIVED" || access === "SUSPENDED") redirect(homeHref(facts.id));
  return (
    <Page width="wide">
      <LiveRefresh asOf={new Date().toISOString()} />
      <DetailBar actions={<span className="meta">What an invited buyer sees</span>} back={{ href: homeHref(facts.id), label: "Edit" }} />
      <InvitedHome heading="h1" home={facts} verified={ownership.review === "APPROVED"} />
    </Page>
  );
}
