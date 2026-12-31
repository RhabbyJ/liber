import { prisma } from "@liber/db";
import type { Thread } from "../../components/messaging/chat";
import type { SessionUser } from "../authz";
import { afterEnd } from "../invites/interest";
import { reminderOf } from "../invites/remind";
import { nextStepOf } from "../invites/sent";
import { lettersAt } from "../loi/letters";
import { toursIn } from "../tours/tours";
import { myChat } from "./chats";
import { lineFor, lineSelect, type LineRow } from "./lines";

/** Lines of one page when somebody opens a chat or scrolls. */
const PAGE = 40;
/** Lines that arrive at once after a while away. When there are more, the browser asks again. */
const MOST_NEW = 200;

type Part = { after?: number; around?: number; before?: number };

/**
 * Everything the screen of one chat needs, in one answer: its newest lines, or those after, around or before one of them,
 * with the state of the deal, the tours and the letter as they are now.
 */
export async function threadOf(viewer: SessionUser, conversationId: string, part: Part = {}): Promise<Thread> {
  const at = new Date().toISOString();
  const { chat, otherId } = await myChat(viewer.id, conversationId);
  // Not at the same time as the chat: what an admin hides in between must not come with the mark that it was hidden already.
  // And no line that the chat does not count yet: beside the one that ends it, the chat would still be open.
  const { more, rows } = await linesOf(conversationId, part, chat.lastSeq);
  const about = rows.flatMap(({ event, refId }) => (event?.startsWith("TOUR_") && refId ? [refId] : []));
  const { inviteId, role, state } = chat;
  const selling = role === "SELLER";
  const [letters, next, reminders, tours] = await Promise.all([
    lettersAt(viewer.id, versionsIn(rows)),
    state.kind !== "ended" ? null : selling ? nextStepOf(viewer, inviteId) : afterEnd(prisma, inviteId).then(async ({ mayAsk }) => (mayAsk ? "ASK" as const : await isListed(viewer.id) ? "FOUND" as const : "OFFLINE" as const)),
    selling && state.kind === "waiting" ? reminderOf(prisma, [inviteId]) : null,
    toursIn(viewer.id, conversationId, [...new Set(about)]),
  ]);
  return {
    at, chat, letters: Object.fromEntries(letters), lines: rows.map((row) => lineFor(row, viewer.id, otherId)), more, next, reminder: reminders?.get(inviteId) ?? null, tours,
  };
}

const isListed = async (userId: string) => (await prisma.buyerProfile.count({ where: { hiddenAt: null, status: "ACTIVE", userId } })) > 0;

/** Where a line about a letter leads changes with the versions after it, so the earlier ones always come along. */
function versionsIn(rows: LineRow[]) {
  return rows.flatMap(({ event, refId }) => {
    if (!event?.startsWith("LOI_") || !refId) return [];
    const [letterId, version] = refId.split(":");
    return version ? Array.from({ length: Number(version) }, (_, index) => `${letterId}:${index + 1}`) : [refId];
  });
}

type Lines = { more: boolean; rows: LineRow[] };

async function linesOf(conversationId: string, { after, around, before = Infinity }: Part, last: number): Promise<Lines> {
  if (after !== undefined) return linesAfter(conversationId, after, last, MOST_NEW);
  if (around === undefined) return linesUpTo(conversationId, Math.min(before - 1, last));
  const [older, newer] = await Promise.all([linesUpTo(conversationId, Math.min(around, last)), linesAfter(conversationId, around, last, PAGE)]);
  return { more: older.more, rows: [...older.rows, ...newer.rows] };
}

async function linesAfter(conversationId: string, after: number, last: number, most: number): Promise<Lines> {
  const rows = await prisma.message.findMany({ orderBy: { seq: "asc" }, select: lineSelect, take: most + 1, where: { conversationId, seq: { gt: after, lte: last } } });
  return { more: rows.length > most, rows: rows.slice(0, most) };
}

async function linesUpTo(conversationId: string, last: number): Promise<Lines> {
  const rows = await prisma.message.findMany({ orderBy: { seq: "desc" }, select: lineSelect, take: PAGE, where: { conversationId, seq: { lte: last } } });
  // Lines are numbered without gaps, so the first one tells whether there is anything before it.
  return { more: (rows.at(-1)?.seq ?? 1) > 1, rows: rows.reverse() };
}
