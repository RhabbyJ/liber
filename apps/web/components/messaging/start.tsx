import Link from "next/link";
import { beginProfile } from "../../lib/buyer-profile";
import { hasRole, isApprovedSeller, type SessionUser } from "../../server/authz";
import { homeStatuses } from "../../server/homes/status";
import type { IconName } from "../icon";
import { SellerAccessNote } from "../seller-access-note";
import { Empty } from "../ui/feedback";

/** For somebody who has never had a chat: how the first one comes about, on every page that would show something of it. */
export async function Start({ icon, title, user }: { icon: IconName; title: string; user: SessionUser }) {
  if (!hasRole(user, "BUYER") && !hasRole(user, "SELLER")) return <Empty icon={icon} title={title}>Chats and tours are for buyers and sellers.</Empty>;
  if (hasRole(user, "SELLER") && !isApprovedSeller(user)) {
    return (
      <div className="stack">
        <SellerAccessNote quiet user={user} />
        <Empty icon={icon} title={title}>Once you can invite buyers and one of them replies, you can talk and plan a tour.</Empty>
      </div>
    );
  }
  const [text, action, href] = hasRole(user, "SELLER") ? sellersNext(await homeStatuses(user.id)) : buyersNext(user.buyerProfile);
  return <Empty actions={<Link className="button" href={href}>{action}</Link>} icon={icon} title={title}>{text}</Empty>;
}

function sellersNext(statuses: Awaited<ReturnType<typeof homeStatuses>>) {
  const homes = [...statuses.values()].filter(({ kind }) => kind !== "ARCHIVED");
  if (!homes.length) return ["Add your home first. Then you can find buyers who fit it and invite them.", "Add your home", "/seller/properties/new"] as const;
  if (!homes.some(({ kind }) => kind === "READY")) return ["You can invite buyers as soon as one of your homes is ready.", "Open your homes", "/seller/properties"] as const;
  return ["Invite a buyer to your home. Once they reply, you can talk and plan a tour.", "Find buyers", "/"] as const;
}

function buyersNext(profile: SessionUser["buyerProfile"]) {
  if (!profile || profile.status === "DRAFT") return ["Sellers can invite you once your profile is published. After that you can talk and plan a tour.", beginProfile(profile), "/buyer/profile"] as const;
  if (profile.status === "ACTIVE" && !profile.hidden) return ["Sellers can find you. When one of them invites you to a home, you can talk and plan a tour.", "Check your profile", "/buyer/profile"] as const;
  return ["Sellers find you by your profile. When one of them invites you to a home, you can talk and plan a tour.", "Open your profile", "/buyer/profile"] as const;
}
