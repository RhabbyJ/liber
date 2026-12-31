import { prisma } from "@liber/db";
import Link from "next/link";
import { writeToUs } from "../server/account/support";
import { homeHref } from "../lib/property-steps";
import { hasRole, isApprovedSeller, type SessionUser } from "../server/authz";
import { unfinishedDeals } from "../server/deals/deals";
import { reviewTime } from "../server/verification/review-time";
import { AskAgain } from "./seller-access-again";
import { NewsRefresh } from "./shell/news-refresh";
import { Alert } from "./ui/feedback";
import { Words } from "./ui/words";

/**
 * For sellers without access: their first verified home opens it, unless an admin has said no or put them on hold. It keeps
 * the page current until then. Nothing for everybody else, so any page may show it to anybody.
 */
export async function SellerAccessNote({ adding = false, user }: { /** On the page that adds a home. */ adding?: boolean; user: SessionUser }) {
  if (!hasRole(user, "SELLER") || isApprovedSeller(user)) return null;
  const asOf = new Date().toISOString();
  return <>{await noteFor(user, adding)}<NewsRefresh asOf={asOf} /></>;
}

async function noteFor(user: SessionUser, adding: boolean) {
  const access = await prisma.sellerAccess.findUnique({ select: { reason: true, reviewedAt: true, status: true }, where: { userId: user.id } });
  if (access?.status === "APPROVED") return null; // decided since this page was asked for
  if (access?.status === "REJECTED") return <Alert action={<AskAgain />} title="Your seller account wasn't approved." tone="bad">{access.reason}</Alert>;
  if (access?.status === "SUSPENDED") {
    const paused = (await unfinishedDeals(prisma, { sellerId: user.id })).length > 0;
    return <Alert title="Your seller account is on hold." tone="bad">{access.reason}{paused ? " Your invites and chats are paused." : ""}<Words text={writeToUs()} /></Alert>;
  }
  if (access?.reviewedAt) {
    const time = await reviewTime("SELLER").catch(() => null);
    return <Alert title="You can see whole profiles and invite buyers once we've checked your seller account." tone="wait">{time ?? "You'll get a notification when it's done."}</Alert>;
  }
  const homes = await prisma.sellerProperty.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, ownershipVerificationStatus: true }, where: { archivedAt: null, ownerUserId: user.id } });
  if (homes.some(({ ownershipVerificationStatus: status }) => status === "PENDING")) {
    return <Alert title="We're checking your home." tone="wait">After that you see whole profiles and can invite buyers.</Alert>;
  }
  return (
    <Alert
      action={adding ? null : <Link className="button secondary sm" href={homes.length ? homeHref(homes[0]!.id, "ownership") : "/seller/properties/new"}>{homes.length ? "Verify my home" : "Add my home"}</Link>}
      title="Verify your home to see whole profiles and invite buyers."
    >
      That way buyers only hear from real owners.
    </Alert>
  );
}
