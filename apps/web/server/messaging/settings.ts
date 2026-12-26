import { prisma } from "@liber/db";
import { myChatDeal } from "./deal";
import { archived as isPutAway } from "./unread";

/** Everything up to this line has been on the person's screen. */
export async function markRead(userId: string, conversationId: string, seq: number) {
  await myChatDeal(prisma, userId, conversationId);
  await moveMarker(userId, conversationId, seq);
}

/**
 * The same for the page of an invite, which also works while chats are switched off. The marker only moves forward, and
 * not past the newest line of the other person. For a buyer who has not answered yet, this is also the moment they have
 * seen the invite.
 */
export async function moveMarker(userId: string, conversationId: string, seq: number) {
  await prisma.$executeRaw`
    UPDATE public."ConversationParticipant" SET "lastReadSeq" = least(${seq}::integer, "newsSeq"), "lastReadAt" = timezone('utc', clock_timestamp())
    WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid AND "lastReadSeq" < least(${seq}::integer, "newsSeq")`;
  // Not in one statement with the marker: that would hold the chat before its invite, the other way round than everybody else.
  await prisma.$executeRaw`
    UPDATE public."Invite" invite SET "viewedAt" = timezone('utc', now())
    FROM public."Conversation" conversation, public."BuyerProfile" profile
    WHERE conversation.id = ${conversationId}::uuid AND invite.id = conversation."inviteId"
      AND profile.id = invite."buyerProfileId" AND profile."userId" = ${userId}::uuid
      AND invite."viewedAt" IS NULL AND invite."acceptedAt" IS NULL AND invite."endedAt" IS NULL AND invite."expiresAt" > timezone('utc', now())`;
}

/** Muted: no counts and no mail. Archived: out of the way until one of the two writes or does something. Unread: as if the other person's newest line had just come. */
export async function changeChat(userId: string, conversationId: string, { archived, muted, unread }: { archived?: boolean; muted?: boolean; unread?: true }) {
  await myChatDeal(prisma, userId, conversationId);
  if (muted !== undefined) {
    await prisma.conversationParticipant.updateMany({
      data: { mutedAt: muted ? new Date() : null }, where: { conversationId, mutedAt: muted ? null : { not: null }, userId },
    });
  }
  if (archived !== undefined) {
    await prisma.$executeRaw`
      UPDATE public."ConversationParticipant" me SET "archivedSeq" = CASE WHEN ${archived}::boolean THEN conversation."lastSeq" END
      FROM public."Conversation" conversation
      WHERE conversation.id = me."conversationId" AND me."conversationId" = ${conversationId}::uuid AND me."userId" = ${userId}::uuid`;
  }
  if (unread) {
    // Whoever has brought a chat back by writing in it does not want it put away again by this.
    await prisma.$executeRaw`
      UPDATE public."ConversationParticipant" me SET "lastReadSeq" = me."newsSeq" - 1, "archivedSeq" = CASE WHEN ${isPutAway} THEN me."archivedSeq" END
      WHERE me."conversationId" = ${conversationId}::uuid AND me."userId" = ${userId}::uuid AND me."newsSeq" > 0 AND me."lastReadSeq" >= me."newsSeq"`;
  }
}
