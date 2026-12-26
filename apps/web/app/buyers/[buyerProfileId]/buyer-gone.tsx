import Link from "next/link";
import { BuyerNotice, NotAvailable } from "../../../components/buyer/buyer-notice";
import { SellerAccessNote } from "../../../components/seller-access-note";
import { hasRole, seesBuyers } from "../../../server/authz";
import { getSessionUser } from "../../../server/session";

/** The same answer for every buyer this person may not open. A seller who is not approved reads why instead, for every address alike. */
export async function BuyerGone() {
  const user = await getSessionUser();
  if (user && hasRole(user, "SELLER") && !seesBuyers(user)) {
    return <BuyerNotice actions={<Link className="button secondary" href="/">Go to the map</Link>} icon="lock" note={<SellerAccessNote user={user} />} title="You can't open buyers right now" />;
  }
  return <NotAvailable />;
}
