import { prisma } from "@liber/db";
import type { Metadata } from "next";
import Link from "next/link";
import { AtAnchor } from "../../../components/guest/at-anchor";
import { AskBeforeLeaving, LiveWhenSaved } from "../../../components/homes/unsaved";
import { Alert, Empty } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";
import { BadgeRow } from "../../../components/verification/badge-row";
import { checkPrice } from "../../../server/identity/price";
import { verification } from "../../../server/buyer/verification";
import { requireSessionRole } from "../../../server/session";
import { testingMode } from "../../../server/testing-mode";
import { confidentialDocumentAccessEnabled } from "../../../server/verification/document-access";
import { reviewTime } from "../../../server/verification/review-time";

export const metadata: Metadata = { title: "Verification" };

export default async function GetVerifiedPage() {
  const user = await requireSessionRole("BUYER", "/buyer/badges");
  const profile = await prisma.buyerProfile.findUnique({ select: { financing: true, id: true, publishedAt: true }, where: { userId: user.id } });
  if (!profile) {
    return (
      <Page title="Verification" width="narrow">
        <Empty actions={<Link className="button" href="/buyer/profile">Start my profile</Link>} icon="check-shield" title="First, your profile">
          Sellers see your badges on it. It takes about two minutes.
        </Empty>
      </Page>
    );
  }

  const standings = await verification(user.id, profile.id, profile.financing);
  const time = standings.some(({ state }) => state === "REVIEW") ? await reviewTime("DOCUMENT").catch(() => null) : null;
  const available = confidentialDocumentAccessEnabled();
  const price = checkPrice();
  return (
    <Page
      back={{ href: "/buyer/profile", label: "Profile" }}
      description="Sellers prefer verified buyers. Only our team opens your documents. Others just see the badge."
      title="Verification"
      width="narrow"
    >
      {available ? null : <Alert title="Documents aren't available right now." tone="wait">You can add and open them again soon. Your badges stay as they are.</Alert>}
      {available && !profile.publishedAt ? (
        <Alert action={<Link className="button secondary sm" href="/buyer/profile">Finish my profile</Link>}>Sellers see your badges once your profile is published.</Alert>
      ) : null}
      <AskBeforeLeaving>
        {standings.map((standing) => (
          <BadgeRow available={available} canTest={standing.type === "PRE_APPROVED" && testingMode()} key={standing.type} price={standing.type === "VERIFIED_IDENTITY" ? price : null} standing={standing} time={time} />
        ))}
        <LiveWhenSaved asOf={new Date().toISOString()} />
      </AskBeforeLeaving>
      <AtAnchor />
    </Page>
  );
}
