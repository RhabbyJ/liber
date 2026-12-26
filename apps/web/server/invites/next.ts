import { prisma } from "@liber/db";
import { firstName } from "../../lib/person";
import { featureOn } from "../features";
import { personSelect, publicPerson } from "../people";

export type NextForBuyer = { at: string; id: string; kind: "invite"; name: string } | { at: string; kind: "tour" };

/** What a buyer has to do or to be at next: the invite that runs out first or the tour both agreed on, whichever is sooner. What is on hold waits for nobody. */
export async function nextForBuyer(buyerId: string): Promise<NextForBuyer | null> {
  const [next] = await prisma.$queryRaw<{ at: Date; inviteId: string; isTour: boolean; sellerId: string }[]>`
    SELECT invite."expiresAt" AT TIME ZONE 'UTC' AS at, deal.invite_id AS "inviteId", false AS "isTour", deal.seller_id::text AS "sellerId"
    FROM app_private.deals deal JOIN public."Invite" invite ON invite.id = deal.invite_id
    WHERE deal.buyer_id = ${buyerId}::uuid AND deal.phase = 'WAITING' AND deal.hold IS NULL
    UNION ALL
    SELECT tour."startsAt", deal.invite_id, true, deal.seller_id::text
    FROM app_private.deals deal JOIN public."Tour" tour ON tour."conversationId" = deal.conversation_id AND tour.status = 'CONFIRMED' AND tour."startsAt" > now()
    WHERE deal.buyer_id = ${buyerId}::uuid AND deal.phase = 'OPEN' AND deal.hold IS NULL AND ${featureOn("MESSAGING", buyerId)}::boolean
    ORDER BY at LIMIT 1`;
  if (!next) return null;
  const at = next.at.toISOString();
  if (next.isTour) return { at, kind: "tour" };
  const seller = await prisma.user.findUniqueOrThrow({ select: personSelect, where: { id: next.sellerId } });
  return { at, id: next.inviteId, kind: "invite", name: firstName(publicPerson(seller)) };
}
