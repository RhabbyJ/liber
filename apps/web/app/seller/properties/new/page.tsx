import { prisma } from "@liber/db";
import type { Metadata } from "next";
import { HomeStart } from "../../../../components/homes/home-start";
import { PlansLink } from "../../../../components/plans/plans-link";
import { SellerAccessNote } from "../../../../components/seller-access-note";
import { Alert } from "../../../../components/ui/feedback";
import { Page } from "../../../../components/ui/page";
import { safeInternalPath } from "../../../../lib/redirect";
import { listFull } from "../../../../server/homes/add";
import { requireSessionRole } from "../../../../server/session";

export const metadata: Metadata = { title: "Add a home" };

export default async function NewHomePage({ searchParams }: PageProps<"/seller/properties/new">) {
  const next = safeInternalPath((await searchParams).next, "");
  const user = await requireSessionRole("SELLER", `/seller/properties/new${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  const note = <SellerAccessNote adding user={user} />;
  const full = await listFull(prisma, user.id);
  const closed = user.sellerStatus === "SUSPENDED" ? note : full ? <Alert action={full.code === "PLAN_LIMIT" ? <PlansLink /> : null}>{full.message}</Alert> : null;
  return (
    <Page back={next ? { href: next, label: "Back" } : { href: "/seller/properties", label: "Your homes" }} width="wide">
      <div className="stack loose">
        {user.sellerStatus === "REJECTED" ? note : null}
        <HomeStart autoFocus closed={closed} next={next} title="Add a home" />
      </div>
    </Page>
  );
}
