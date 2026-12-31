import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BySide } from "../components/guest/by-side";
import { LoggedInAs } from "../components/guest/logged-in-as";
import { MessagePage } from "../components/guest/message-page";
import { Words } from "../components/ui/words";
import { supportEmail } from "../server/account/support";
import { hasRole, type SessionUser } from "../server/authz";
import { getSessionUser } from "../server/session";

// The root not-found shares the layout's segment, so the title is written out in full.
export const metadata: Metadata = { title: { absolute: "Nothing here · LiberDoor" } };

/** The same for a page that does not exist and for one that somebody else may see. Only what this account is not for says so. */
export default async function NotFoundPage() {
  const user = await getSessionUser().catch(() => null);
  return (
    <BySide
      buyers={user && !hasRole(user, "BUYER") ? <OtherSide title="This page is for buyers" user={user} /> : undefined}
      sellers={user && !hasRole(user, "SELLER") ? <OtherSide title="This page is for sellers" user={user} /> : undefined}
    >
      <MessagePage
        action={<ToTheMap />}
        picture={<Image alt="An empty lot under two old oaks" fill loading="eager" sizes="520px" src="/images/homes/land-2.webp" />}
        title="There's nothing here"
      >
        <p>This page was removed, it&apos;s private, or the address has a typo.</p>
        <LoggedInAs />
      </MessagePage>
    </BySide>
  );
}

const ToTheMap = () => <Link className="button" href="/">Go to the map</Link>;

function OtherSide({ title, user }: { title: string; user: SessionUser }) {
  const [is, wants] = hasRole(user, "BUYER") ? ["buying", "sell"] : hasRole(user, "SELLER") ? ["selling", "buy"] : [];
  const support = supportEmail();
  return (
    <MessagePage action={<ToTheMap />} title={title}>
      {is ? <p>Your account is for {is}.{support ? <Words text={` Write to ${support} if you want to ${wants}, too.`} /> : null}</p> : null}
      <LoggedInAs />
    </MessagePage>
  );
}
