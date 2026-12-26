import { Prisma } from "@liber/db";
import type { LoiSeller } from "@liber/validators";
import { inTransaction } from "../core/db";
import { notFound } from "../core/errors";
import { lockThread, namesFor, orSay, requireGoing } from "./change";

/**
 * A letter names its buyer, but whoever prepares the agreement also has to know who sells. The seller adds that once both
 * have agreed, and can correct it or take it back (null) while the chat goes on. The buyer sees it and the PDF of both has
 * it, but it is no part of the terms and of no version.
 */
export function saveSeller(userId: string, letterId: string, seller: LoiSeller | null): Promise<{ who: string }> {
  return inTransaction(async (tx) => {
    const { deal, state, thread: { letter, role } } = await lockThread(tx, userId, letterId);
    if (role !== "SELLER" || state !== "aligned") throw notFound();
    const { other: who } = await namesFor(tx, letter, role);
    await orSay("Your contact was not saved.", async () => requireGoing(deal, who));
    await tx.loiNegotiation.update({ data: { sellerContact: seller ?? Prisma.DbNull }, select: { id: true }, where: { id: letter.id } });
    return { who };
  });
}
