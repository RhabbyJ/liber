import { prisma, Prisma } from "@liber/db";
import type { Live, NotificationItem } from "../lib/live";
import { firstName } from "../lib/person";
import { waitingFor } from "./admin/waiting";
import { hasRole, type SessionUser } from "./authz";
import { waitingInviteCount } from "./deals/deals";
import { featureOn } from "./features";
import { sellerTurnCount } from "./homes/talks";
import { newestUnreadChat, unreadConversationCount } from "./messaging/unread";
import { NOTICES } from "./notify/catalogue";
import { publicPerson } from "./people";

const RECENT_NOTIFICATION_LIMIT = 5;
const NOTIFICATION_PAGE_SIZE = 30;

type Row = Omit<NotificationItem, "actionLabel">;

/** One notification as the browser gets it: the time as text, as in every JSON answer. */
const item = Prisma.sql`told.id, told.type, told.title, told.body, told.href, told."readAt" IS NOT NULL AS read, to_char(told."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"`;
const mine = (user: SessionUser) => Prisma.sql`public."Notification" told WHERE told."userId" = ${user.id}::uuid`;
const unread = (user: SessionUser) => Prisma.sql`(SELECT count(*)::integer FROM ${mine(user)} AND told."readAt" IS NULL)`;
const newestFirst = Prisma.sql`ORDER BY told."createdAt" DESC, told.id DESC`;

/** Rows from before 2026-12 have types the catalogue does not know. */
const actionOf = (type: string) => (Object.hasOwn(NOTICES, type) ? NOTICES[type as keyof typeof NOTICES].action : "Open");
const asShown = (row: Row): NotificationItem => ({ ...row, actionLabel: actionOf(row.type) });

/**
 * Everything the frame shows about this person, in one round trip to the database: it is read with every page.
 * `openChat` is in front of them right now. What arrives there is seen at once, so it does not count.
 */
export async function readActivity(user: SessionUser, openChat?: string): Promise<Live> {
  const chats = featureOn("MESSAGING", user.id);
  type Read = Omit<Live, "newestChat" | "recent"> & { newestChat: { id: string; other: Parameters<typeof publicPerson>[0] } | null; recent: Row[] };
  const [{ newestChat, recent, ...counts }] = await prisma.$queryRaw<Read[]>`
    SELECT floor(extract(epoch FROM now()) * 1000)::double precision AS at, ${unread(user)} AS "unreadNotifications",
      ${chats ? unreadConversationCount(user.id, openChat) : Prisma.sql`0`} AS "unreadConversations",
      ${chats ? newestUnreadChat(user.id, openChat) : Prisma.sql`NULL::jsonb`} AS "newestChat",
      ${hasRole(user, "BUYER") ? waitingInviteCount(user.id) : Prisma.sql`0`} AS "waitingInvites",
      ${chats && hasRole(user, "SELLER") ? sellerTurnCount(user.id) : Prisma.sql`0`} AS "waitingBuyers",
      ${hasRole(user, "ADMIN") ? waitingFor(user.id) : Prisma.sql`0`} AS "adminWork",
      ARRAY(SELECT to_jsonb(item) FROM (SELECT ${item} FROM ${mine(user)} ${newestFirst} LIMIT ${RECENT_NOTIFICATION_LIMIT}) item) AS recent`;
  return { ...counts, newestChat: newestChat && { id: newestChat.id, name: firstName(publicPerson(newestChat.other)) }, recent: recent.map(asShown) };
}

export async function unreadNotificationCount(user: SessionUser) {
  const [{ count }] = await prisma.$queryRaw<{ count: number }[]>`SELECT ${unread(user)} AS count`;
  return count;
}

/** One page of the signed-in person's notifications, newest first. `next` continues after its last one. */
export async function readNotificationPage(user: SessionUser, { before, unreadOnly = false }: { before?: string | null; unreadOnly?: boolean } = {}) {
  const after = parseCursor(before);
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT ${item} FROM ${mine(user)}
      ${unreadOnly ? Prisma.sql`AND told."readAt" IS NULL` : Prisma.empty}
      ${after ? Prisma.sql`AND (told."createdAt", told.id) < (${after.createdAt}::timestamp, ${after.id})` : Prisma.empty}
    ${newestFirst} LIMIT ${NOTIFICATION_PAGE_SIZE + 1}`;
  const items = rows.slice(0, NOTIFICATION_PAGE_SIZE).map(asShown);
  const last = items.at(-1);
  return { items, next: rows.length > items.length && last ? `${last.createdAt}_${last.id}` : null };
}

/** Only a position in the reader's own list, so a made-up one shows nothing it should not. February 30 is no position. */
function parseCursor(value: string | null | undefined) {
  const [, createdAt = "", id] = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)_(.{1,100})$/.exec(value ?? "") ?? [];
  const at = Date.parse(createdAt);
  return id && !Number.isNaN(at) && new Date(at).toISOString() === createdAt ? { createdAt, id } : null;
}

/**
 * One, everything, or whatever leads to the pages somebody has in front of them, to a place on them as well ("/buyer/badges#funds").
 * Other people's ids look like read ones: nothing happens.
 */
export async function markNotificationsRead(user: SessionUser, input: { all: true } | { hrefs: string[] } | { notificationId: string }) {
  await prisma.notification.updateMany({
    data: { readAt: new Date() },
    where: {
      readAt: null,
      userId: user.id,
      ...("notificationId" in input ? { id: input.notificationId } : {}),
      ...("hrefs" in input ? { OR: [{ href: { in: input.hrefs } }, ...input.hrefs.map((href) => ({ href: { startsWith: `${href}#` } }))] } : {}),
    },
  });
}
