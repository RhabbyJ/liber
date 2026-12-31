import { prisma } from "@liber/db";
import type { Metadata } from "next";
import { HomeStart } from "../../../../components/homes/home-start";
import { NoRoom } from "../../../../components/plans/no-room";
import { SellerAccessNote } from "../../../../components/seller-access-note";
import { Page } from "../../../../components/ui/page";
import { countOf } from "../../../../lib/format";
import { safeInternalPath } from "../../../../lib/redirect";
import { listFull } from "../../../../server/homes/add";
import { requireSessionRole } from "../../../../server/session";

export const metadata: Metadata = { title: "Add a home" };

export default async function NewHomePage({ searchParams }: PageProps<"/seller/properties/new">) {
  const next = safeInternalPath((await searchParams).next);
  const here = `/seller/properties/new${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  const user = await requireSessionRole("SELLER", here);
  const note = <SellerAccessNote adding user={user} />;
  const isOnHold = user.sellerStatus === "SUSPENDED";
  const full = isOnHold ? null : await listFull(prisma, user.id);
  return (
    <Page back={next ? { href: next, label: "Back" } : { href: "/seller/properties", label: "Your homes" }} width="wide">
      <div className="stack loose">
        {user.sellerStatus === "REJECTED" ? note : null}
        <HomeStart
          autoFocus
          closed={isOnHold ? note : full && <NoRoom full={full} here={here} />}
          next={next}
          title={full ? `${full.name} has room for ${countOf(full.room, "home")}` : "Add a home"}
        />
      </div>
    </Page>
  );
}
