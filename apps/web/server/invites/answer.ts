import { prisma } from "@liber/db";
import type { DealRole } from "../../lib/deal-text";
import { inTransaction } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { closedError, endDeals, findMyDeal, lockMyDeal } from "../deals/deals";
import { moveMarker } from "../messaging/settings";

/** The buyer says no. The seller is told, and can invite them again. */
export const decline = (buyerId: string, inviteId: string) => endUnanswered(buyerId, inviteId, {
  answered: "You already replied to this invite. You can end the chat in Messages.", reason: "DECLINED", role: "BUYER",
});

/** The seller takes back an invite nobody has answered. The buyer is told. */
export const withdraw = (sellerId: string, inviteId: string) => endUnanswered(sellerId, inviteId, {
  answered: "The buyer replied in the meantime, so this invite can't be withdrawn anymore. Open the chat to answer.", reason: "WITHDRAWN", role: "SELLER",
});

/**
 * Refuses once the invite was answered or is over; a review that pauses it takes nobody's no away. Twice is the same as
 * once, because the browser asks again by itself when an answer got lost.
 */
function endUnanswered(userId: string, inviteId: string, { answered, reason, role }: { answered: string; reason: "DECLINED" | "WITHDRAWN"; role: DealRole }) {
  return inTransaction(async (tx) => {
    const deal = await lockMyDeal(tx, userId, { inviteId });
    if (deal.role !== role) throw notFound();
    if (deal.phase === "OPEN") throw conflict(answered);
    if (deal.phase === "ENDED" && deal.endReason !== reason) throw closedError(deal);
    await endDeals(tx, { actorId: userId, inviteIds: [inviteId], reason });
  });
}

/**
 * The buyer has the invite on the screen, with everything the seller wrote so far. That is the same as reading it in the
 * chat, also while chats are switched off, and tells the seller that it was seen.
 */
export async function markSeen(buyerId: string, inviteId: string, seq: number) {
  const { conversationId, role } = await findMyDeal(prisma, buyerId, { inviteId });
  if (role !== "BUYER") throw notFound();
  await moveMarker(buyerId, conversationId, seq);
}
