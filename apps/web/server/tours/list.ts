import { prisma } from "@liber/db";
import type { TourPage } from "../../components/messaging/tour-parts";
import type { DealState } from "../../lib/deal-text";
import { tourEnd } from "../../lib/tour-times";
import { chatsOf } from "../messaging/chats";
import { seenBy, type Row } from "./tours";

/** Nobody has more, and without an end one person could make the page slow. */
const MOST = 500;
/** No tour takes longer, so whatever began before that is over. */
const LONGEST = 2 * 3_600_000;

/**
 * Somebody's tours in all their chats, as far as they matter now: what is suggested or agreed, what somebody else called
 * off and would still lie ahead, and of each chat the last tour that took place, `past` of them.
 */
export async function myTours(viewerId: string, past = 10): Promise<TourPage> {
  const now = new Date();
  const rows = await prisma.tour.findMany({
    orderBy: { startsAt: "desc" },
    take: MOST,
    where: {
      conversation: { participants: { some: { userId: viewerId } } },
      OR: [{ status: { in: ["CONFIRMED", "DONE", "PROPOSED"] } }, { startsAt: { gt: new Date(now.getTime() - LONGEST) }, status: "CANCELLED" }],
    },
  });
  // A tour is over as soon as its time is, also before the job has closed it.
  const isOver = ({ durationMinutes, startsAt, status }: Row) => status === "DONE" || (status === "CONFIRMED" && tourEnd(startsAt!, durationMinutes) <= now);
  const open = rows.filter((tour) => tour.status === "PROPOSED" || (tour.status === "CONFIRMED" && !isOver(tour)));
  const done = firstOfEach(rows.filter(isOver));
  const lastDone = done.slice(0, past);
  const cancelled = firstOfEach(rows.filter(({ status }) => status === "CANCELLED").sort((one, other) => other.createdAt.getTime() - one.createdAt.getTime()));

  const chats = await chatsOf(viewerId, [...new Set([...open, ...lastDone, ...cancelled].map(({ conversationId }) => conversationId))]);
  const isNews = (tour: Row) => {
    const chat = chats.get(tour.conversationId);
    return chat !== undefined && wasCalledOff(tour, chat.state, viewerId) && !open.some((other) => other.conversationId === tour.conversationId && isInstead(other, tour));
  };
  // The chats themselves bring what is open, and what is over but not closed.
  const others = [...lastDone.filter(({ status }) => status === "DONE"), ...cancelled.filter(isNews)];
  const seen = await seenBy(viewerId, others);
  return {
    asOf: now.toISOString(),
    past: done.length,
    tours: [
      ...[...chats.values()].flatMap((chat) => chat.tours.map((tour) => ({ chat, tour }))),
      ...others.flatMap(({ conversationId }, index) => {
        const chat = chats.get(conversationId);
        return chat ? [{ chat, tour: seen[index]! }] : [];
      }),
    ],
  };
}

/** The first row of each chat. */
const firstOfEach = (rows: Row[]) => rows.filter(({ conversationId }, index) => rows.findIndex((row) => row.conversationId === conversationId) === index);

/** Not by the reader, who knows it. */
function wasCalledOff(tour: Row, state: DealState, viewerId: string) {
  if (state.kind !== "ended") return tour.decidedByUserId !== viewerId;
  if (state.reason.endsWith("_BY_YOU")) return false;
  // When the end of the chat called it off, whoever had agreed to the time still stands as the one who decided.
  return tour.updatedAt >= new Date(state.at) || tour.decidedByUserId !== viewerId;
}

/** Whether they have agreed on something else than the tour that was called off, or suggested it afterwards. */
const isInstead = (other: Row, off: Row) => other.status === "CONFIRMED" || other.createdAt > off.decidedAt!;
