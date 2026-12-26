import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ReceivedInviteView } from "../../../../components/invites/received-invite";
import { AppError } from "../../../../server/core/errors";
import { receivedInvite } from "../../../../server/invites/received";
import { requireSessionRole } from "../../../../server/session";

type Route = { params: Promise<{ inviteId: string }> };

/** Read once for the title and the page. */
const read = cache(async (inviteId: string) => {
  const user = await requireSessionRole("BUYER", `/buyer/invites/${encodeURIComponent(inviteId)}`);
  return receivedInvite(user.id, inviteId).catch((error: unknown) => {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  });
});

export async function generateMetadata({ params }: Route): Promise<Metadata> {
  return { title: (await read((await params).inviteId)).home.name };
}

export default async function InvitePage({ params }: Route) {
  return <ReceivedInviteView asOf={new Date().toISOString()} invite={await read((await params).inviteId)} />;
}
