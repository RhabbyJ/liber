import type { prisma } from "@liber/db";
import { notFound } from "../core/errors";
import type { Tx } from "../core/db";
import { findMyDeal, lockMyDeal, type MyDeal } from "../deals/deals";
import { featureOn } from "../features";

/** Messaging can be on for some people only; then both have to be among them. */
export const chatsOn = (deal: Pick<MyDeal, "buyerId" | "sellerId">) => featureOn("MESSAGING", deal.buyerId, deal.sellerId);

/** The deal behind one of my conversations. A stranger's gets the same answer as one that does not exist. */
export async function myChatDeal(client: Pick<typeof prisma, "$queryRaw">, userId: string, conversationId: string) {
  return allowed(await findMyDeal(client, userId, { conversationId }));
}

/** The same, held still until the transaction ends. */
export async function lockMyChatDeal(tx: Tx, userId: string, conversationId: string) {
  return allowed(await lockMyDeal(tx, userId, { conversationId }));
}

function allowed(deal: MyDeal) {
  if (!chatsOn(deal)) throw notFound();
  return deal;
}
