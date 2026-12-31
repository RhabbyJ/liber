import { prisma } from "@liber/db";
import { INVITE_HOURS } from "@liber/validators";
import Link from "next/link";
import { beginProfile } from "../../lib/buyer-profile";
import type { SessionUser } from "../../server/authz";
import { buyerFacts, buyerSelect } from "../../server/buyers/facts";
import { Empty } from "../ui/feedback";

const CAN_BE_FOUND = `Sellers can find you. When one of them invites you to a home, it shows up here, and you have ${INVITE_HOURS} hours to reply.`;

/** No invites yet: why, and the one thing that helps. */
export async function NoneReceived({ buyerProfile: profile }: Pick<SessionUser, "buyerProfile">) {
  const [asSeen, inReview] = await Promise.all([
    profile ? prisma.buyerProfile.findUnique({ select: buyerSelect, where: { id: profile.id } }) : null,
    profile ? prisma.verificationDocument.count({ where: { buyerProfileId: profile.id, reviewStatus: "PENDING" } }) : 0,
  ]);
  const [text, action, href] = !profile || profile.status === "DRAFT"
    ? ["Sellers can invite you once your profile is published.", beginProfile(profile), "/buyer/profile"]
    : profile.status === "PAUSED" || profile.hidden
      ? ["Sellers can't find your profile right now.", "Open your profile", "/buyer/profile"]
      : inReview || !asSeen || buyerFacts(asSeen).badges.length
        ? [CAN_BE_FOUND, "Check your profile", "/buyer/profile"]
        : [`${CAN_BE_FOUND} They see a green shield on verified buyers.`, "Get verified", "/buyer/badges"];
  return <Empty actions={<Link className="button" href={href}>{action}</Link>} icon="mail" title="No invites yet">{text}</Empty>;
}
