import { prisma, Prisma } from "@liber/db";
import type { ChatTab } from "@liber/validators";
import type { Chat, ChatPage, ChatRow } from "../../components/messaging/chat";
import { endText } from "../../components/messaging/next-step";
import { firstName } from "../../lib/person";
import { notFound } from "../core/errors";
import { dealsOf, dealState } from "../deals/deals";
import { featureOn } from "../features";
import { homeSelect } from "../homes/facts";
import { homeFor, lineHome } from "../invites/home";
import { letterCounts, lettersAt, lettersOf } from "../loi/letters";
import { personSelect, publicPerson } from "../people";
import { currentTours, tourCounts } from "../tours/tours";
import { chatsOn } from "./deal";
import { excerpt, lastLine, type NewestLine } from "./lines";
import { archived, hasNews, isArchived, unreadLine } from "./unread";

const PAGE = 30;
/** Nobody reads more than this in a badge. */
const MOST_UNREAD = 100;

/** These chats as this person sees them, with the id of the other one, which no browser gets. Those that are not theirs are missing. */
async function myChats(viewerId: string, ids: string[]): Promise<{ chat: Chat; otherId: string }[]> {
  if (!ids.length) return [];
  const [deals, blocks, conversations, newest, tours, letters] = await Promise.all([
    dealsOf(prisma, viewerId, { conversationIds: ids }),
    prisma.userBlock.findMany({ select: { blockedUserId: true }, where: { blockerUserId: viewerId } }),
    prisma.conversation.findMany({
      select: {
        id: true, invite: { select: { property: { select: homeSelect } } }, lastMessageAt: true, lastSeq: true, moderationUpdatedAt: true,
        participants: { select: { archivedSeq: true, lastReadSeq: true, mutedAt: true, newsSeq: true, user: { select: personSelect }, userId: true } },
        propertySnapshot: true,
      },
      where: { id: { in: ids }, participants: { some: { userId: viewerId } } },
    }),
    prisma.$queryRaw<(NewestLine & { id: string; unread: number; wroteAt: Date | null })[]>`
      SELECT me."conversationId"::text AS id, newest.*,
        newest.event IS NOT DISTINCT FROM 'TOUR_CANCELLED' AND EXISTS (
          SELECT 1 FROM public."Tour" tour WHERE tour."conversationId" = me."conversationId" AND tour.id::text = newest."refId" AND tour."startsAt" IS NULL
        ) AS "tookBack",
        -- As many as they have written. What somebody only did, such as agreeing to a tour, counts as one when that is all there is.
        (SELECT coalesce(nullif(count(*) FILTER (WHERE written), 0), least(count(*), 1))::integer FROM (
          SELECT line."senderUserId" IS NOT NULL AS written FROM public."Message" line WHERE ${unreadLine} LIMIT ${MOST_UNREAD}::integer) unread) AS unread,
        (SELECT own."createdAt" FROM public."Message" own
          WHERE own."conversationId" = me."conversationId" AND own."senderUserId" = me."userId" ORDER BY own.seq DESC LIMIT 1) AS "wroteAt"
      FROM public."ConversationParticipant" me CROSS JOIN LATERAL (
        SELECT "actorUserId"::text, "senderUserId"::text, body, event::text, "moderationStatus"::text, "refId"
        FROM public."Message" WHERE "conversationId" = me."conversationId" ORDER BY seq DESC LIMIT 1) newest
      WHERE me."userId" = ${viewerId}::uuid AND me."conversationId" = ANY (${ids}::uuid[])`,
    currentTours(viewerId, ids),
    lettersOf(viewerId, ids),
  ]);
  const isLetter = ({ event, refId }: NewestLine) => refId !== null && Boolean(event?.startsWith("LOI_"));
  const about = await lettersAt(viewerId, newest.filter(isLetter).map(({ refId }) => refId!));
  const blocked = new Set(blocks.map(({ blockedUserId }) => blockedUserId));
  const dealOf = new Map(deals.map((deal) => [deal.conversationId, deal]));
  const newestOf = new Map(newest.map((line) => [line.id, line]));
  return conversations.flatMap((conversation) => {
    const { id, invite, lastMessageAt, lastSeq, moderationUpdatedAt, participants, propertySnapshot } = conversation;
    const deal = dealOf.get(id);
    const line = newestOf.get(id);
    const me = participants.find(({ userId }) => userId === viewerId);
    const other = participants.find(({ userId }) => userId === deal?.otherId);
    if (!deal || !line || !me || !other || !chatsOn(deal)) return [];
    const person = publicPerson(other.user);
    const selling = deal.role === "SELLER";
    const state = dealState(deal);
    const said = lastLine(line, viewerId, deal.otherId, firstName(person), isLetter(line) ? about.get(line.refId!)?.about : line.refId);
    const chat: Chat = {
      answered: deal.acceptedAt !== null,
      archived: isArchived(me),
      blocked: blocked.has(deal.otherId),
      home: lineHome(homeFor(deal.role, invite.property, { shown: deal.homeShown, snapshot: propertySnapshot, version: deal.homeVersion })),
      homeHref: selling ? `/seller/properties/${deal.propertyId}/edit` : `/buyer/invites/${deal.inviteId}`,
      id,
      inviteId: deal.inviteId,
      // Why it ended says more than that it did.
      last: { ...(state.kind === "ended" ? { text: endText(state, deal.role, firstName(person)), you: false } : said), at: lastMessageAt.toISOString() },
      lastSeq,
      letter: letters.get(id) ?? null,
      mayStartLetter: !selling && deal.phase === "OPEN" && !deal.hold && !letters.has(id) && featureOn("LOI", deal.buyerId, deal.sellerId),
      moderatedAt: moderationUpdatedAt?.toISOString() ?? null,
      muted: me.mutedAt !== null,
      newsSeq: me.newsSeq,
      person,
      profileId: selling ? deal.buyerProfileId : null,
      readSeq: me.lastReadSeq,
      role: deal.role,
      sentAt: deal.sentAt.toISOString(),
      state,
      ...tours.get(id)!,
      // Before the first reply it is the invite that is new, and that is counted with the invites.
      unread: deal.acceptedAt ? line.unread : 0,
      wroteAt: line.wroteAt?.toISOString() ?? null,
    };
    return [{ chat, otherId: deal.otherId }];
  });
}

export const chatsOf = async (viewerId: string, ids: string[]) => new Map((await myChats(viewerId, ids)).map(({ chat }) => [chat.id, chat]));

/** One of my chats, or the same "not found" for a stranger's and a missing one. */
export async function myChat(viewerId: string, id: string) {
  const [mine] = await myChats(viewerId, [id]);
  if (!mine) throw notFound();
  return mine;
}

const TABS: Record<ChatTab, Prisma.Sql> = { all: Prisma.sql`NOT ${archived}`, archived, unread: hasNews };

/** One page of the list, newest first. A search looks through every tab. */
export async function chatPage(viewerId: string, { after, q, tab }: { after?: string; q?: string; tab: ChatTab }): Promise<ChatPage> {
  const at = new Date().toISOString();
  const [endedAt, endedWith] = after?.split("_") ?? [];
  const found = q ? await matching(viewerId, q) : null;
  const which = found ? Prisma.sql`conversation.id = ANY (${[...found.keys()]}::uuid[])` : TABS[tab];
  const rows = await prisma.$queryRaw<{ at: string; id: string }[]>`
    SELECT conversation.id::text, (extract(epoch FROM conversation."lastMessageAt") * 1000)::bigint::text AS at
    FROM public."ConversationParticipant" me JOIN public."Conversation" conversation ON conversation.id = me."conversationId"
    WHERE me."userId" = ${viewerId}::uuid AND ${which}
      ${after ? Prisma.sql`AND (conversation."lastMessageAt", conversation.id) < (${isoOf(endedAt)}::timestamp, ${endedWith}::uuid)` : Prisma.empty}
    ORDER BY conversation."lastMessageAt" DESC, conversation.id DESC LIMIT ${PAGE + 1}::integer`;
  const page = rows.slice(0, PAGE);
  const ids = page.map(({ id }) => id);
  const goesOn = Boolean(q || after);
  const [chats, letters, tours] = await Promise.all([
    chatsOf(viewerId, ids),
    goesOn ? undefined : letterCounts(viewerId),
    goesOn ? undefined : tourCounts(viewerId),
  ]);
  const last = page.at(-1);
  return {
    at,
    letters: letters && { open: letters.open, total: letters.total },
    next: rows.length > PAGE && last ? `${last.at}_${last.id}` : null,
    rows: ids.flatMap((id) => {
      const chat = chats.get(id);
      const line = found?.get(id);
      return chat ? [line ? { ...chat, found: line } : chat] : [];
    }),
    tours,
  };
}

/** Whether there is, or ever was, any chat. */
export async function hasChats(viewerId: string) {
  return (await prisma.conversationParticipant.findFirst({ select: { conversationId: true }, where: { userId: viewerId } })) !== null;
}

const isoOf = (milliseconds: string) => new Date(Number(milliseconds)).toISOString().slice(0, -1);

/**
 * My chats that have all these words, in any order: in the name of the other person, in the home, or in one message. What
 * was found there comes with it, the newest first. People are found only by the name they show, "Maya R.": whoever types a
 * full surname must not learn that it fits. Homes are found by the address the invite was about.
 */
async function matching(viewerId: string, q: string): Promise<Map<string, ChatRow["found"]>> {
  const words = q.split(/\s+/).filter(plain);
  if (!words.length) return new Map();
  const conversations = await prisma.conversation.findMany({
    orderBy: { lastMessageAt: "desc" },
    select: { id: true, participants: { select: { user: { select: personSelect } }, where: { userId: { not: viewerId } } }, propertySnapshot: true },
    take: 5_000,
    where: { participants: { some: { userId: viewerId } } },
  });
  const asked = conversations.map(({ id, participants, propertySnapshot }) => {
    const home = (propertySnapshot ?? {}) as Record<string, unknown>;
    const about = plain([...participants.map(({ user }) => publicPerson(user).name), home.addressLine1, home.addressLine2, home.city, home.zip].filter(Boolean).join(" "));
    return { id, missing: words.filter((word) => !about.includes(plain(word))) };
  });
  const lines = await linesSaying(asked.filter(({ missing }) => missing.length), words);
  return new Map(asked.flatMap(({ id, missing }) => (missing.length && !lines.has(id) ? [] : [[id, lines.get(id)]])));
}

const plain = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[\s,#]+/g, " ").trim();

/** The newest message of each of these chats with all the words that are still missing. What an admin removed cannot be found any more either. */
async function linesSaying(asked: { id: string; missing: string[] }[], words: string[]) {
  if (!asked.length) return new Map<string, NonNullable<ChatRow["found"]>>();
  const wanted = asked.map(({ id, missing }) => ({ id, patterns: missing.map((word) => `%${word.replace(/[\\%_]/g, (sign) => `\\${sign}`)}%`) }));
  const lines = await prisma.$queryRaw<{ at: Date; body: string; id: string; seq: number }[]>`
    SELECT wanted.id::text, line.*
    FROM jsonb_to_recordset(${JSON.stringify(wanted)}::jsonb) AS wanted(id uuid, patterns text[]) CROSS JOIN LATERAL (
      SELECT "createdAt" AS at, body, seq FROM public."Message"
      WHERE "conversationId" = wanted.id AND kind <> 'SYSTEM' AND "moderationStatus" <> 'REDACTED' AND body ILIKE ALL (wanted.patterns)
      ORDER BY seq DESC LIMIT 1) line`;
  return new Map(lines.map(({ at, body, id, seq }) => [id, { at: at.toISOString(), seq, text: excerpt(body, words) }]));
}
