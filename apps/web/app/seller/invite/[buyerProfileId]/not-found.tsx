import { BuyerGone } from "../../../../components/invites/new-invite";
import { hasRole } from "../../../../server/authz";
import { getSessionUser } from "../../../../server/session";
import NotFoundPage from "../../../not-found";

/** Whether there is such a buyer is nothing for somebody who does not sell. */
export default async function InviteNotFound() {
  const user = await getSessionUser().catch(() => null);
  return user && !hasRole(user, "SELLER") ? <NotFoundPage /> : <BuyerGone />;
}
