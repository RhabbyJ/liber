import { prisma } from "@liber/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LiveRefresh } from "../../../components/invites/live-refresh";
import { IdentityState } from "../../../components/identity/state";
import { Alert } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";
import { safeInternalPath } from "../../../lib/redirect";
import { hasRole } from "../../../server/authz";
import { accountNameFrom, canBeginAnew, currentCheck, IDENTITY_PAGE } from "../../../server/identity/check";
import { checkPrice } from "../../../server/identity/price";
import { includesCheck } from "../../../server/plans/plans";
import { requireUser } from "../../../server/session";
import { isNameChecked, isOnPapers } from "../../../server/account/me";

export const metadata: Metadata = { title: "ID check" };

/** Everything about somebody's own ID check. People come here before Stripe, and Stripe sends them back here. */
export default async function IdentityPage({ searchParams }: PageProps<"/account/identity">) {
  const wanted = safeInternalPath((await searchParams).next);
  const user = await requireUser(wanted ? `${IDENTITY_PAGE}?next=${encodeURIComponent(wanted)}` : IDENTITY_PAGE);
  const price = checkPrice();
  if (!price) notFound();
  const { check, isStale } = await currentCheck(user.id);
  const isFixed = await isNameChecked(user.id);
  const suggested = check?.status === "OTHER_NAME" && !await isOnPapers(user.id) ? accountNameFrom(check.nameOnId!) : null;
  return (
    <Page back={{ href: "/account", label: "Account" }} title="ID check" width="narrow">
      <LiveRefresh asOf={new Date().toISOString()} />
      {isStale ? <Alert tone="wait">We can&apos;t reach Stripe right now, so this may be out of date. Load the page again in a minute.</Alert> : null}
      <IdentityState
        check={check && { expiresAt: check.expiresAt?.toISOString() ?? null, nameOnId: check.nameOnId, problem: check.problem, status: check.status }}
        canRenew={check?.status === "VERIFIED" && canBeginAnew(check)}
        isBuying={hasRole(user, "BUYER")}
        isDraft={user.buyerProfile?.status === "DRAFT"}
        isSelling={hasRole(user, "SELLER")}
        mayRename={!isFixed}
        name={user.name ?? ""}
        next={wanted || check?.next || null}
        price={await includesCheck(prisma, user.id) ? null : price}
        suggested={suggested}
      />
    </Page>
  );
}
