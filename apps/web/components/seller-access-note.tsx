import { prisma } from "@liber/db";
import Link from "next/link";
import { beginProfile } from "../lib/buyer-profile";
import { writeToUs } from "../server/account/support";
import { hasRole, isApprovedSeller, type SessionUser } from "../server/authz";
import { sellerStep } from "../server/buyers/seller-step";
import { unfinishedDeals } from "../server/deals/deals";
import { reviewTime } from "../server/verification/review-time";
import { AskAgain } from "./seller-access-again";
import { NewsRefresh } from "./shell/news-refresh";
import { Alert } from "./ui/feedback";
import { Words } from "./ui/words";

type Props = {
  /** On the page that adds a home. */
  adding?: boolean;
  /** On pages that are about something else: what was decided, and not the step that is the seller's own. The map, the homes and an invite say that. */
  quiet?: boolean;
  /** Where it speaks for both halves: somebody who also buys, and has no profile that sellers can find yet. */
  buying?: boolean;
  user: SessionUser;
};

/**
 * For sellers without access: their first verified home opens it, unless an admin has said no or put them on hold. It keeps
 * the page current until then. Nothing for everybody else, so any page may show it to anybody.
 */
export async function SellerAccessNote({ user, ...where }: Props) {
  if (!hasRole(user, "SELLER") || isApprovedSeller(user)) return null;
  const asOf = new Date().toISOString();
  return <>{await noteFor(user, where)}<NewsRefresh asOf={asOf} /></>;
}

async function noteFor(user: SessionUser, { adding = false, buying = false, quiet = false }: Omit<Props, "user">) {
  const step = await sellerStep(user.id);
  if (!step) return null; // decided since this page was asked for
  switch (step.kind) {
    case "rejected": return <Alert action={<AskAgain />} title="Your seller account wasn't approved." tone="bad">{step.reason}</Alert>;
    case "hold": {
      const paused = (await unfinishedDeals(prisma, { sellerId: user.id })).length > 0;
      return <Alert title="Your seller account is on hold." tone={step.ours ? "wait" : "bad"}>{step.reason}{paused ? " Your invites and chats are paused." : ""}<Words text={writeToUs()} /></Alert>;
    }
    case "account": {
      const time = await reviewTime("SELLER").catch(() => null);
      return <Alert title="You can see whole profiles and invite buyers once we've checked your seller account." tone="wait">{time ?? "You'll get a notification when it's done."}</Alert>;
    }
    case "home": return <Alert title="We're checking your home." tone="wait">After that you see whole profiles and can invite buyers.</Alert>;
    case "verify": {
      if (quiet) return null;
      const [does, costs] = [step.hasHome ? "Verify my home" : "Add my home", step.price ? `The ID check costs ${step.price}, once for all your homes.` : ""];
      if (buying) {
        return (
          <Alert title="Two things left.">
            <Link className="link" href="/buyer/profile">{beginProfile(user.buyerProfile)}</Link>, so sellers can invite you.{" "}
            <Link className="link" href={step.href}>{does}</Link>, to see whole profiles and invite buyers. {costs}
          </Alert>
        );
      }
      return (
        <Alert action={adding ? null : <Link className="button secondary sm" href={step.href}>{does}</Link>} title="Verify your home to see whole profiles and invite buyers.">
          That way buyers only hear from real owners. {costs}
        </Alert>
      );
    }
  }
}
