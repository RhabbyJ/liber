import Link from "next/link";
import type { SessionUser } from "../../server/authz";
import { sellerStep } from "../../server/buyers/seller-step";
import { SellerAccessNote } from "../seller-access-note";
import { NewsRefresh } from "../shell/news-refresh";
import { Empty } from "../ui/feedback";

/** Saved, for a seller who may not open buyers yet: what it is for and the one step to it. While they wait for us, the note says what for. */
export async function NothingSavedYet({ user }: { user: SessionUser }) {
  const asOf = new Date().toISOString();
  const step = await sellerStep(user.id);
  if (step?.kind !== "verify") return <SellerAccessNote user={user} />;
  return (
    <>
      <Empty actions={<Link className="button" href={step.href}>{step.hasHome ? "Verify my home" : "Add my home"}</Link>} icon="heart" title="No saved buyers yet">
        Once your home is verified, press the heart on a buyer to keep them here.{step.price ? ` The ID check costs ${step.price}, once for all your homes.` : ""}
      </Empty>
      <NewsRefresh asOf={asOf} />
    </>
  );
}
