import type { Prisma } from "@liber/db";
import type { Line } from "../../components/messaging/chat";
import { systemLine, type SystemEvent } from "../../lib/deal-text";
import { tookBack } from "../../lib/tour-times";

/** What a query has to read for lineFor() and lineText(). */
export const lineSelect = {
  actorUserId: true, body: true, clientMessageId: true, createdAt: true, event: true, id: true, kind: true, moderationStatus: true, refId: true,
  senderUserId: true, seq: true,
} as const satisfies Prisma.MessageSelect;
export type LineRow = Prisma.MessageGetPayload<{ select: typeof lineSelect }>;

const REMOVED = "This message was removed by LiberDoor.";

/** A line as one of the two people sees it: "me" and "them" instead of ids, and nobody at all when it was an admin or the clock. */
export function lineFor(row: LineRow, viewerId: string, otherId: string): Line {
  const removed = row.moderationStatus === "REDACTED";
  return {
    at: row.createdAt.toISOString(),
    by: causedBy(row, viewerId, otherId),
    ...(row.senderUserId === viewerId ? { clientId: row.clientMessageId } : {}),
    ...(row.event ? { event: row.event } : {}),
    id: row.id,
    ...(row.kind === "INVITE" ? { invite: true as const } : {}),
    ...(row.refId ? { ref: row.refId } : {}),
    ...(removed ? { removed: true as const } : {}),
    seq: row.seq,
    text: row.event ? "" : removed ? REMOVED : row.body,
  };
}

function causedBy({ actorUserId, senderUserId }: Pick<LineRow, "actorUserId" | "senderUserId">, viewerId: string, otherId: string) {
  const cause = senderUserId ?? actorUserId;
  return cause === viewerId ? "me" : cause === otherId ? "them" : null;
}

/** `tookBack` when it is about times for a tour that nobody had agreed to. */
export type NewestLine = Pick<LineRow, "actorUserId" | "body" | "event" | "moderationStatus" | "refId" | "senderUserId"> & { tookBack: boolean };

/** The newest line of a chat in one row of the list. `name` is the other person's, `about` what lettersAt() says of a line about a letter. */
export function lastLine(row: NewestLine, viewerId: string, otherId: string, name: string, about: string | null | undefined = row.refId) {
  const by = causedBy(row, viewerId, otherId);
  const who = by === "me" ? "you" : by === "them" ? name : null;
  const text = row.event ? (row.tookBack && who ? tookBack(who) : systemLine(row.event as SystemEvent, who, about))
    : row.moderationStatus === "REDACTED" ? REMOVED : shorten(row.body);
  return { text, they: by === "them" && !row.event && row.moderationStatus !== "REDACTED", you: by === "me" && !row.event };
}

/** A row ends before that anyway. */
const SHOWN = 160;
function shorten(text: string) {
  const characters = [...text.replace(/\s+/g, " ").trim()];
  return characters.length > SHOWN ? `${characters.slice(0, SHOWN).join("").trimEnd()}…` : characters.join("");
}

/** One line of text, from a little before the first of the words that were searched for. */
export function excerpt(text: string, words: string[]) {
  const line = text.replace(/\s+/g, " ").trim();
  const found = Math.min(...words.map((word) => line.toLowerCase().indexOf(word.toLowerCase())).filter((at) => at >= 0));
  if (found < 30 || found === Infinity) return shorten(line);
  const start = line.lastIndexOf(" ", found - 20) + 1;
  return `…${shorten(line.slice(start))}`;
}
