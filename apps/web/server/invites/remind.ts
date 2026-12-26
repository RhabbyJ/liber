import { INVITE_REMINDER } from "@liber/validators";
import type { prisma } from "@liber/db";
import { endTime } from "../../lib/format";
import { inTransaction } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { closedError, lockMyDeal } from "../deals/deals";
import { chatsOn } from "../messaging/deal";
import { queueMail } from "../notify/notify";

/** The one reminder a seller has for an invite nobody answered: possible from `at`, or already sent. */
export type Reminder = { at: string } | { sentAt: string };

/** For each of these invites. */
export async function reminderOf(client: Pick<typeof prisma, "$queryRaw">, inviteIds: string[]): Promise<Map<string, Reminder>> {
  const rows = await client.$queryRaw<{ at: Date; id: string; sentAt: Date | null }[]>`
    SELECT invite.id, invite."sentAt" + interval '24 hours' AS at, min(line."createdAt") AS "sentAt"
    FROM public."Invite" invite JOIN public."Conversation" conversation ON conversation."inviteId" = invite.id
    LEFT JOIN public."Message" line ON line."conversationId" = conversation.id AND line.kind = 'GUIDED' AND line."templateKey" = ${INVITE_REMINDER.value}
    WHERE invite.id = ANY (${inviteIds}::text[])
    GROUP BY invite.id`;
  return new Map(rows.map(({ at, id, sentAt }) => [id, sentAt ? { sentAt: sentAt.toISOString() } : { at: at.toISOString() }]));
}

/**
 * Asks once more, after a day. It is a message of the conversation, and the buyer gets the mail an unread message brings.
 * An invite has one reminder, so asking twice is the same as asking once.
 */
export function remind(sellerId: string, inviteId: string) {
  return inTransaction(async (tx) => {
    const deal = await lockMyDeal(tx, sellerId, { inviteId });
    if (deal.role !== "SELLER") throw notFound();
    if (deal.phase === "OPEN") throw conflict("The buyer replied already. Open the chat to answer.");
    if (deal.phase !== "WAITING" || deal.hold) throw closedError(deal);
    if (!chatsOn(deal)) throw conflict("Messages are closed right now. Try again a little later.");
    const reminder = (await reminderOf(tx, [inviteId])).get(inviteId)!;
    if ("sentAt" in reminder) return;
    if (Date.parse(reminder.at) > Date.now()) throw conflict(`You can send a reminder from ${endTime(reminder.at)}.`);

    const { buyerId, conversationId } = deal;
    await tx.message.create({
      data: {
        body: INVITE_REMINDER.text, clientMessageId: crypto.randomUUID(), conversationId, kind: "GUIDED", senderUserId: sellerId,
        templateKey: INVITE_REMINDER.value, templateVersion: INVITE_REMINDER.version,
      },
      select: { id: true },
    });
    const { lastReadSeq, mutedAt } = await tx.conversationParticipant.findUniqueOrThrow({
      select: { lastReadSeq: true, mutedAt: true }, where: { conversationId_userId: { conversationId, userId: buyerId } },
    });
    // Nothing else can be written before the buyer replies, so this is the only mail of its kind until then. It leads to the invite, where they can reply.
    if (!mutedAt) await queueMail(tx, { eventKey: `MESSAGE:${conversationId}:${lastReadSeq}`, href: `/buyer/invites/${inviteId}`, kind: "MESSAGE", subjectId: conversationId, userId: buyerId });
  });
}
