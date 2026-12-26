import { prisma } from "@liber/db";
import type { MessageInput } from "@liber/validators";
import type { Line } from "../../components/messaging/chat";
import { inTransaction, isUniqueViolation, type Tx } from "../core/db";
import { AppError, conflict } from "../core/errors";
import { acceptDeal, closedError, requireOpen, type MyDeal } from "../deals/deals";
import { summarizeError } from "../error-summary";
import { queueMail } from "../notify/notify";
import { lockMyChatDeal, myChatDeal } from "./deal";
import { lineFor, lineSelect } from "./lines";

/**
 * Sends one message. The buyer's first one accepts the invite. The same `clientMessageId` again gives the same message
 * back, also when the conversation has ended since. The database numbers the lines and has the last word on who may write.
 */
export async function sendMessage(userId: string, conversationId: string, { body, clientMessageId }: MessageInput): Promise<Line> {
  const [deal, before] = await Promise.all([myChatDeal(prisma, userId, conversationId), sentBefore(userId, conversationId, clientMessageId)]);
  if (before) return lineFor(before, userId, deal.otherId);
  const add = (tx: Tx) => tx.message.create({ data: { body, clientMessageId, conversationId, kind: "FREE_TEXT", senderUserId: userId }, select: lineSelect });
  try {
    if (deal.phase === "WAITING") {
      return lineFor(await inTransaction(async (tx) => {
        await acceptDeal(tx, await lockMyChatDeal(tx, userId, conversationId));
        return add(tx);
      }), userId, deal.otherId);
    }
    requireOpen(deal);
    return lineFor(await inTransaction(async (tx) => {
      const line = await add(tx);
      await mailWhenUnread(tx, conversationId, deal.otherId);
      return line;
    }), userId, deal.otherId);
  } catch (error) {
    // Two tries at the same moment: the other one was faster.
    if (isUniqueViolation(error)) {
      const line = await sentBefore(userId, conversationId, clientMessageId);
      if (line) return lineFor(line, userId, deal.otherId);
      throw conflict("This message couldn't be sent. Try again.");
    }
    throw await inWords(error, userId, conversationId);
  }
}

const sentBefore = (senderUserId: string, conversationId: string, clientMessageId: string) =>
  prisma.message.findFirst({ select: lineSelect, where: { clientMessageId, conversationId, senderUserId } });

/**
 * One mail per silence, not one per message: the key names the last line the other person has read, and when they last
 * looked, because a chat can be marked as unread. So there is no second mail before they have looked. Whether it is still
 * unread is checked again when it is sent. Call it after the message: from then on the other one's marker stands still
 * until the transaction ends.
 */
async function mailWhenUnread(tx: Tx, conversationId: string, userId: string) {
  const { lastReadAt, lastReadSeq, mutedAt } = await tx.conversationParticipant.findUniqueOrThrow({
    select: { lastReadAt: true, lastReadSeq: true, mutedAt: true }, where: { conversationId_userId: { conversationId, userId } },
  });
  if (mutedAt) return;
  const eventKey = `MESSAGE:${conversationId}:${lastReadSeq}:${lastReadAt?.getTime() ?? 0}`;
  // What still waits from an earlier silence goes, or there would be two mails about one message. What could not be sent
  // makes room, or this silence would never bring one.
  await tx.emailOutbox.deleteMany({
    where: { kind: "MESSAGE", OR: [{ status: { in: ["CANCELLED", "FAILED"] } }, { idempotencyKey: { not: `${userId}:${eventKey}` }, status: "PENDING" }], subjectId: conversationId, userId },
  });
  await queueMail(tx, { eventKey, href: `/messages/${conversationId}`, kind: "MESSAGE", subjectId: conversationId, userId });
}

/** The database refuses a message when the deal ended or was paused a moment ago; then the person hears why. */
async function inWords(error: unknown, userId: string, conversationId: string) {
  if (error instanceof AppError || summarizeError(error).dbCode !== "42501") return error;
  const deal: MyDeal = await myChatDeal(prisma, userId, conversationId);
  return deal.phase === "OPEN" && !deal.hold ? conflict("This message couldn't be sent. Try again.") : closedError(deal);
}
