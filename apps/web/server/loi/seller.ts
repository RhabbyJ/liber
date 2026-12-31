import { Prisma } from "@liber/db";
import type { LoiSeller } from "@liber/validators";
import { isAgreed } from "../../components/loi/types";
import { inTransaction } from "../core/db";
import { invalid, notFound } from "../core/errors";
import { addSystemLine } from "../deals/deals";
import { notify } from "../notify/notify";
import { lockThread, namesFor, orSay, requireGoing } from "./change";
import { refOf } from "./thread";

/**
 * A letter names its buyer, but whoever prepares the agreement also has to know who sells. The seller adds that once both
 * have agreed, and can correct it or take it back (null) while the chat goes on. The buyer sees it and the PDF of both has
 * it, but it is no part of the terms and of no version. The buyer is told: a PDF from before does not say who sells.
 */
export function saveSeller(userId: string, letterId: string, seller: LoiSeller | null): Promise<{ who: string }> {
  return inTransaction(async (tx) => {
    const { deal, state, thread: { letter, letters, role, versions } } = await lockThread(tx, userId, letterId);
    if (role !== "SELLER" || !isAgreed(state)) throw notFound();
    const { about, other: who } = await namesFor(tx, letter, role);
    await orSay("Your contact was not saved.", async () => requireGoing(deal, who));
    const before = letter.sellerContact as LoiSeller | null;
    if (!before && !seller) throw invalid("Enter your legal name.", { name: "Enter the legal name." });
    if (before && seller && before.email === seller.email && before.name === seller.name && before.phone === seller.phone) return { who };
    await tx.loiNegotiation.update({ data: { sellerContact: seller ?? Prisma.DbNull }, select: { id: true }, where: { id: letter.id } });
    if (seller) {
      const line = await addSystemLine(tx, letter.conversationId, "LOI_SELLER_NAMED", userId, refOf(letter.id, versions.length));
      await notify(tx, "LOI_SELLER_NAMED", deal.otherId, { ...about, exchangeId: letters[0]!.id, line, negotiationId: letter.id });
    }
    return { who };
  });
}
