import { Prisma } from "@liber/db";

/**
 * What "unread" means. For each of the two people of a chat the database keeps "newsSeq", the newest line the other one
 * caused, and "lastReadSeq", the line up to which they have seen everything. Whoever writes or ends the chat has seen what
 * came before, also when they never opened it: whoever blocks somebody needs no count for that. What they do elsewhere, such
 * as a new price or a yes on the page of all tours, leaves messages unread. What nobody did, such as an invite that ran out,
 * is no news. `me` is the reader's ConversationParticipant row.
 */
export const unreadLine = Prisma.sql`
  line."conversationId" = me."conversationId" AND line.seq > me."lastReadSeq" AND coalesce(line."senderUserId", line."actorUserId") <> me."userId"`;

/** Put away, and neither of the two has written or done anything since. */
export const archived = Prisma.sql`coalesce(me."archivedSeq" >= greatest(me."newsSeq", me."lastReadSeq"), false)`;
/** The same rule for a row that has been read already. */
export const isArchived = ({ archivedSeq, lastReadSeq, newsSeq }: { archivedSeq: number | null; lastReadSeq: number; newsSeq: number }) =>
  archivedSeq !== null && archivedSeq >= Math.max(lastReadSeq, newsSeq);

/**
 * With something unread that calls for attention: a muted chat does not, nor one that was put away unread. Before the
 * buyer's first reply there is only the invite, which has a count and notices of its own.
 */
export const hasNews = Prisma.sql`me."newsSeq" > me."lastReadSeq" AND me."mutedAt" IS NULL AND NOT ${archived}
  AND EXISTS (SELECT 1 FROM public."Invite" answered WHERE answered.id = conversation."inviteId" AND answered."acceptedAt" IS NOT NULL)`;

/** Those of one person, without the chat that is `open`. */
const unreadOf = (userId: string, open?: string) => Prisma.sql`
  public."ConversationParticipant" me JOIN public."Conversation" conversation ON conversation.id = me."conversationId"
  WHERE me."userId" = ${userId}::uuid ${open ? Prisma.sql`AND conversation.id <> ${open}::uuid` : Prisma.empty} AND ${hasNews}`;

/** The number in the navigation: as many as the tab "Unread" shows. */
export const unreadConversationCount = (userId: string, open?: string) => Prisma.sql`(SELECT count(*)::integer FROM ${unreadOf(userId, open)})`;

/** The one in which something happened last, and who is on the other side of it. */
export const newestUnreadChat = (userId: string, open?: string) => Prisma.sql`(
  SELECT jsonb_build_object('id', newest.id, 'other', jsonb_build_object('avatarVariant', other."avatarVariant", 'email', other.email, 'id', other.id, 'name', other.name))
  FROM (SELECT conversation.id FROM ${unreadOf(userId, open)} ORDER BY conversation."lastMessageAt" DESC LIMIT 1) newest
  JOIN public."ConversationParticipant" they ON they."conversationId" = newest.id AND they."userId" <> ${userId}::uuid
  JOIN public."User" other ON other.id = they."userId")`;
