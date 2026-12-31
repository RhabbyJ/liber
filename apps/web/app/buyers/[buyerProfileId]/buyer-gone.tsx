import Link from "next/link";
import { BuyerNotice, NotAvailable } from "../../../components/buyer/buyer-notice";
import { OtherSide } from "../../../components/guest/other-side";
import { SellerAccessNote } from "../../../components/seller-access-note";
import { hasRole, seesBuyers } from "../../../server/authz";
import { getSessionUser } from "../../../server/session";

/** The same answer for every buyer this person may not open. A seller who is not approved and somebody who doesn't sell read why instead, for every address alike. */
export async function BuyerGone() {
  const user = await getSessionUser();
  if (user && !seesBuyers(user)) {
    if (!hasRole(user, "SELLER")) return <OtherSide side="SELLER" user={user} />;
    return <BuyerNotice actions={<Link className="button secondary" href="/">Go to the map</Link>} icon="lock" note={<SellerAccessNote user={user} />} title="You can't open buyers right now" />;
  }
  return <NotAvailable />;
}
