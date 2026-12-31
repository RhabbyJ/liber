import type { Prisma } from "@liber/db";
import { inTransaction } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { lockMyDeal, requireOpen } from "../deals/deals";
import { featureOn } from "../features";
import { knownTo } from "./state";

/**
 * The letter of a conversation: the newest one there is, or a new empty one for the buyer. Nothing tells the seller that
 * it was begun, and it counts for nobody before the first line is written.
 */
export function startLetter(viewerId: string, conversationId: string): Promise<string> {
  return inTransaction(async (tx) => {
    const deal = await lockMyDeal(tx, viewerId, { conversationId });
    const { buyerId, homeVersion, inviteId, propertyId, role, sellerId } = deal;
    if (!featureOn("LOI", buyerId, sellerId)) throw notFound();
    const known = await tx.loiNegotiation.findFirst({ orderBy: { attempt: "desc" }, select: { id: true }, where: { AND: [knownTo(viewerId), { conversationId }] } });
    if (known) return known.id;
    if (role === "SELLER") throw conflict("The buyer writes the first letter of intent (LOI). You can answer it with a counter.");
    requireOpen(deal);

    const { _max: { attempt } } = await tx.loiNegotiation.aggregate({ _max: { attempt: true }, where: { conversationId } });
    const [{ snapshot }] = await tx.$queryRaw<{ snapshot: Prisma.JsonObject }[]>`SELECT app_private.home_snapshot(${propertyId}) AS snapshot`;
    const { id } = await tx.loiNegotiation.create({
      data: {
        attempt: (attempt ?? 0) + 1, buyerUserId: buyerId, conversationId, inviteId, propertyId, propertyIdentityVersion: homeVersion, propertySnapshot: snapshot,
        sellerUserId: sellerId,
      },
      select: { id: true },
    });
    return id;
  });
}
