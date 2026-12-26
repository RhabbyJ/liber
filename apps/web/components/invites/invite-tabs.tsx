import { hasRole, type SessionUser } from "../../server/authz";
import { waitingInvites } from "../../server/invites/lists";
import { Tabs } from "../ui/tabs";

/** Received and sent, for somebody who is buyer and seller. Everybody else has only one of them and needs no tabs. */
export async function InviteTabs({ current, user }: { current: "/buyer/invites" | "/seller/invites"; user: SessionUser }) {
  if (!hasRole(user, "BUYER") || !hasRole(user, "SELLER")) return null;
  return (
    <Tabs
      current={current}
      items={[{ count: await waitingInvites(user.id), href: "/buyer/invites", label: "Received" }, { href: "/seller/invites", label: "Sent" }]}
      label="Invites"
    />
  );
}
