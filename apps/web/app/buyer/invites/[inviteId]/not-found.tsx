import Link from "next/link";
import { LoggedInAs } from "../../../../components/guest/logged-in-as";
import { MessagePage } from "../../../../components/guest/message-page";
import { hasRole } from "../../../../server/authz";
import { getSessionUser } from "../../../../server/session";
import NotFoundPage from "../../../not-found";

/** The one answer for an invite that belongs to somebody else and for one that never existed. A seller learns that it is a buyer's page. */
export default async function InviteNotFound() {
  const user = await getSessionUser().catch(() => null);
  if (user && !hasRole(user, "BUYER")) return <NotFoundPage />;
  return (
    <MessagePage action={<Link className="button" href="/buyer/invites">See your invites</Link>} title="We can't find this invite">
      <p>It may have gone to another account of yours, or the link isn&apos;t right.</p>
      <LoggedInAs />
    </MessagePage>
  );
}
