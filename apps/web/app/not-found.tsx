import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BySide } from "../components/guest/by-side";
import { LoggedInAs } from "../components/guest/logged-in-as";
import { MessagePage } from "../components/guest/message-page";
import { OtherSide } from "../components/guest/other-side";
import { hasRole } from "../server/authz";
import { getSessionUser } from "../server/session";

// The root not-found shares the layout's segment, so the title is written out in full.
export const metadata: Metadata = { title: { absolute: "Nothing here · LiberDoor" } };

/** The same for a page that does not exist and for one that somebody else may see. Only what this account is not for says so. */
export default async function NotFoundPage() {
  const user = await getSessionUser().catch(() => null);
  return (
    <BySide
      buyers={user && !hasRole(user, "BUYER") ? <OtherSide side="BUYER" user={user} /> : undefined}
      sellers={user && !hasRole(user, "SELLER") ? <OtherSide side="SELLER" user={user} /> : undefined}
    >
      <MessagePage
        action={<Link className="button" href="/">Go to the map</Link>}
        picture={<Image alt="An empty lot under two old oaks" fill loading="eager" sizes="520px" src="/images/homes/land-2.webp" />}
        title="There's nothing here"
      >
        <p>This page was removed, it&apos;s private, or the address has a typo.</p>
        <LoggedInAs />
      </MessagePage>
    </BySide>
  );
}
