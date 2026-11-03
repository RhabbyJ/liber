import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getBuyerInviteProperty } from "../../../../server/contracts";
import { respondToBuyerInvite } from "../../../../server/form-actions";
import { BuyerInvitePropertyView } from "./property-view";

// Fixed on purpose: property addresses stay out of tab titles and browser history.
export const metadata: Metadata = { title: "Shared property" };

export default async function BuyerInvitePropertyPage({ params }: { params: Promise<{ inviteId: string }> }) {
  const { inviteId } = await params;
  const invite = await getBuyerInviteProperty(inviteId);
  if (!invite) notFound();
  return <BuyerInvitePropertyView action={respondToBuyerInvite} actionId={crypto.randomUUID()} invite={invite} />;
}
