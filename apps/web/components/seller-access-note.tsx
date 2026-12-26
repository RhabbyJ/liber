import { prisma } from "@liber/db";
import Link from "next/link";
import { writeToUs } from "../server/account/support";
import { hasRole, isApprovedSeller, type SessionUser } from "../server/authz";
import { unfinishedDeals } from "../server/deals/deals";
import { reviewTime } from "../server/verification/review-time";
import { AskAgain } from "./seller-access-again";
import { NewsRefresh } from "./shell/news-refresh";
import { Alert } from "./ui/feedback";
import { Words } from "./ui/words";

/**
 * For sellers without access: whether it is being checked, was rejected (and asking again) or is on hold, and why. It keeps
 * the page current until then. Nothing for everybody else, so any page may show it to anybody.
 */
export async function SellerAccessNote({ adding = false, user }: { /** On the page that adds a home. */ adding?: boolean; user: SessionUser }) {
  if (!hasRole(user, "SELLER") || isApprovedSeller(user)) return null;
  const asOf = new Date().toISOString();
  return <>{await noteFor(user, adding)}<NewsRefresh asOf={asOf} /></>;
}

async function noteFor(user: SessionUser, adding: boolean) {
  const access = await prisma.sellerAccess.findUnique({ select: { reason: true, status: true }, where: { userId: user.id } });
  if (access?.status === "APPROVED") return null; // decided since this page was asked for
  if (access?.status === "REJECTED") return <Alert action={<AskAgain />} title="Your seller account wasn't approved." tone="bad">{access.reason}</Alert>;
  if (access?.status === "SUSPENDED") {
    const paused = (await unfinishedDeals(prisma, { sellerId: user.id })).length > 0;
    return <Alert title="Your seller account is on hold." tone="bad">{access.reason}{paused ? " Your invites and chats are paused." : ""}<Words text={writeToUs()} /></Alert>;
  }
  const [time, homes] = await Promise.all([reviewTime("SELLER").catch(() => null), prisma.sellerProperty.count({ where: { archivedAt: null, ownerUserId: user.id } })]);
  return (
    <Alert title="You can see whole profiles and invite buyers once we've checked your seller account." tone="wait">
      {time ?? "You'll get a notification when it's done."}
      {adding || homes ? null : <> You can <Link className="link" href="/seller/properties/new">add your home</Link> in the meantime.</>}
    </Alert>
  );
}
