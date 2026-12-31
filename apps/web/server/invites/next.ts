import { prisma } from "@liber/db";
import { firstName } from "../../lib/person";
import { featureOn } from "../features";
import { personSelect, publicPerson } from "../people";

type To = { id: string; name: string };
export type NextForBuyer =
  | ({ at: string; kind: "invite" | "letter" } & To)
  | { at: string; kind: "tour" }
  /** Nothing waits, but there are terms both agreed on. */
  | ({ kind: "agreed" } & To);

/**
 * What a buyer has to do or to be at next: the invite or the letter that runs out first or the tour both agreed on, whichever
 * is sooner. What is on hold waits for nobody. Without any of it, the terms they agreed on last.
 */
export async function nextForBuyer(buyerId: string): Promise<NextForBuyer | null> {
  const [next] = await prisma.$queryRaw<{ at: Date | null; id: string; kind: NextForBuyer["kind"]; sellerId: string }[]>`
    SELECT invite."expiresAt" AT TIME ZONE 'UTC' AS at, deal.invite_id AS id, 'invite' AS kind, deal.seller_id::text AS "sellerId"
    FROM app_private.deals deal JOIN public."Invite" invite ON invite.id = deal.invite_id
    WHERE deal.buyer_id = ${buyerId}::uuid AND deal.phase = 'WAITING' AND deal.hold IS NULL
    UNION ALL
    SELECT tour."startsAt", tour.id::text, 'tour', deal.seller_id::text
    FROM app_private.deals deal JOIN public."Tour" tour ON tour."conversationId" = deal.conversation_id AND tour.status = 'CONFIRMED' AND tour."startsAt" > now()
    WHERE deal.buyer_id = ${buyerId}::uuid AND deal.phase = 'OPEN' AND deal.hold IS NULL AND ${featureOn("MESSAGING", buyerId)}::boolean
    UNION ALL
    SELECT version."responseDeadline" AT TIME ZONE 'UTC', letter.id::text, 'letter', deal.seller_id::text
    FROM app_private.deals deal JOIN public."LoiNegotiation" letter ON letter."conversationId" = deal.conversation_id AND letter.status = 'AWAITING_BUYER_RESPONSE'
      JOIN public."LoiRevision" version ON version.id = letter."currentRevisionId" AND version."responseDeadline" > timezone('utc', now())
    WHERE deal.buyer_id = ${buyerId}::uuid AND deal.phase = 'OPEN' AND deal.hold IS NULL AND ${featureOn("LOI", buyerId)}::boolean
    UNION ALL
    (SELECT NULL, letter.id::text, 'agreed', deal.seller_id::text
    FROM app_private.deals deal JOIN public."LoiNegotiation" letter ON letter."conversationId" = deal.conversation_id AND letter.status = 'TERMS_ALIGNED'
    WHERE deal.buyer_id = ${buyerId}::uuid AND deal.phase = 'OPEN' AND letter."fellThroughAt" IS NULL AND ${featureOn("LOI", buyerId)}::boolean
    ORDER BY letter."closedAt" DESC LIMIT 1)
    ORDER BY at NULLS LAST LIMIT 1`;
  if (!next) return null;
  const at = next.at?.toISOString() ?? "";
  if (next.kind === "tour") return { at, kind: "tour" };
  const seller = await prisma.user.findUniqueOrThrow({ select: personSelect, where: { id: next.sellerId } });
  return { at, id: next.id, kind: next.kind, name: firstName(publicPerson(seller)) };
}
