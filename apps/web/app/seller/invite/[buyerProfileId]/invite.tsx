import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { LAST_HOME } from "../../../../components/buyer/last-home";
import { BuyerAway, NewInviteView, NotYet } from "../../../../components/invites/new-invite";
import { firstName } from "../../../../lib/person";
import { isApprovedSeller } from "../../../../server/authz";
import { newInvite } from "../../../../server/invites/compose";
import { requireSessionRole } from "../../../../server/session";

export type InviteRoute = { params: Promise<{ buyerProfileId: string }>; searchParams: Promise<{ home?: string | string[] }> };

/** Read once for the title and the page. The form itself finds `home` in the address. */
const read = cache(async (id: string, home: string | undefined) => {
  const seller = await requireSessionRole("SELLER", `/seller/invite/${encodeURIComponent(id)}${home ? `?home=${encodeURIComponent(home)}` : ""}`);
  const approved = isApprovedSeller(seller);
  return { approved, invite: approved ? await newInvite(seller, id, (await cookies()).get(LAST_HOME)?.value) : null, seller };
});

async function dataOf({ params, searchParams }: InviteRoute) {
  const [{ buyerProfileId }, { home }] = await Promise.all([params, searchParams]);
  return read(buyerProfileId, typeof home === "string" ? home : undefined);
}

export async function inviteTitle(route: InviteRoute): Promise<Metadata> {
  const { invite } = await dataOf(route);
  return { title: invite && "buyer" in invite ? `Invite ${firstName(invite.buyer.person)}` : "Invite a buyer" };
}

/** The same page over another one and on its own. */
export async function Invite(route: InviteRoute) {
  const { approved, invite, seller } = await dataOf(route);
  if (!approved) return <NotYet seller={seller} />;
  if (!invite) notFound();
  return "away" in invite ? <BuyerAway buyer={invite} /> : <NewInviteView invite={invite} />;
}
