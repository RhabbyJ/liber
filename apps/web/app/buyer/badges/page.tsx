import { prisma } from "@liber/db";
import type { Metadata } from "next";
import Link from "next/link";
import { AtAnchor } from "../../../components/guest/at-anchor";
import { AskBeforeLeaving, LiveWhenSaved } from "../../../components/homes/unsaved";
import { Alert, Empty } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";
import { BadgeRow } from "../../../components/verification/badge-row";
import { beginProfile } from "../../../lib/buyer-profile";
import { checkPrice } from "../../../server/identity/price";
import { verification } from "../../../server/buyer/verification";
import { requireSessionRole } from "../../../server/session";
import { testingMode } from "../../../server/testing-mode";
import { reviewTime } from "../../../server/verification/review-time";

export const metadata: Metadata = { title: "Verification" };

export default async function GetVerifiedPage() {
  const user = await requireSessionRole("BUYER", "/buyer/badges");
  const profile = await prisma.buyerProfile.findUnique({ select: { financing: true, hiddenAt: true, id: true, publishedAt: true, status: true }, where: { userId: user.id } });
  if (!profile) {
    return (
      <Page title="Verification" width="narrow">
        <Empty actions={<Link className="button" href="/buyer/profile">{beginProfile(profile)}</Link>} icon="check-shield" title="First, your profile">
          Sellers see your badges on it. It takes about two minutes.
        </Empty>
      </Page>
    );
  }

  const standings = await verification(user.id, profile.id, profile.financing);
  const time = standings.some(({ state }) => state === "REVIEW") ? await reviewTime("DOCUMENT").catch(() => null) : null;
  const price = checkPrice();
  // The check is what a profile needs to go online, so it stands above the papers.
  const rows = price ? [...standings].sort((one, other) => Number(other.type === "VERIFIED_IDENTITY") - Number(one.type === "VERIFIED_IDENTITY")) : standings;
  return (
    <Page
      back={{ href: "/buyer/profile", label: "Profile" }}
      description="Sellers prefer verified buyers. Only our team opens your documents. Others just see the badge."
      title="Verification"
      width="narrow"
    >
      {!profile.publishedAt ? (
        <Alert action={<Link className="button secondary sm" href="/buyer/profile">{beginProfile(profile)}</Link>}>Sellers see your badges once your profile is published.</Alert>
      ) : null}
      <AskBeforeLeaving>
        {rows.map((standing) => (
          <BadgeRow canTest={standing.type === "PRE_APPROVED" && testingMode()} isFound={profile.status === "ACTIVE" && !profile.hiddenAt} key={standing.type} price={standing.type === "VERIFIED_IDENTITY" ? price : null} standing={standing} time={time} />
        ))}
        <LiveWhenSaved asOf={new Date().toISOString()} />
      </AskBeforeLeaving>
      <AtAnchor />
    </Page>
  );
}
