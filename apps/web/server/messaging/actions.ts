"use server";

import { chatParams, reportInput } from "@liber/validators";
import { tellOfReport } from "../admin/reports";
import { action } from "../core/action";
import { inTransaction } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { blockPerson, endDeals } from "../deals/deals";
import { lockMyChatDeal, myChatDeal } from "./deal";
import { ENDING, REPORT } from "./limits";

/** Either side can end a conversation for good. Its tours and its open letter end with it. Field: conversationId. */
export const endConversation = action({ input: chatParams, limit: ENDING, name: "chat.end" }, async ({ input, user }) => {
  await inTransaction(async (tx) => {
    const deal = await lockMyChatDeal(tx, user.id, input.conversationId);
    const buying = deal.role === "BUYER";
    if (deal.phase === "WAITING") throw conflict(buying ? "Nobody has replied yet. Decline the invite instead." : "Nobody has replied yet. Withdraw the invite instead.");
    if (deal.phase === "OPEN") await endDeals(tx, { actorId: user.id, inviteIds: [deal.inviteId], reason: buying ? "CLOSED_BY_BUYER" : "CLOSED_BY_SELLER" });
  });
});

/**
 * Tells the admins about one message of the other person. The database keeps a copy of it and of the lines around it.
 * Fields: conversationId, messageId, category, details, and block to block the person as well.
 */
export const reportMessage = action({ input: reportInput, limit: REPORT, name: "message.report" }, async ({ input, user }) => {
  const { block, category, conversationId, details, messageId } = input;
  await inTransaction(async (tx) => {
    const deal = await myChatDeal(tx, user.id, conversationId);
    const line = await tx.message.findFirst({ select: { id: true }, where: { conversationId, id: messageId, senderUserId: deal.otherId } });
    if (!line) throw notFound();
    // Once is enough: a second report of the same message adds nothing. The database fills in the evidence.
    const [report] = await tx.messageReport.createManyAndReturn({
      data: { category, conversationId, details, evidenceBodySnapshot: "", evidenceContext: {}, messageId, reportedUserId: deal.otherId, reporterUserId: user.id },
      select: { id: true }, skipDuplicates: true,
    });
    if (report) await tellOfReport(tx, report.id);
    if (block) await blockPerson(tx, { blockedId: deal.otherId, blockerId: user.id });
  });
  return { message: block ? "Reported and blocked. We'll look at it." : "Reported. We'll look at it." };
});
