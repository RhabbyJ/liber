import { prisma, type Prisma } from "@liber/db";
import { TOUR_DAYS_AHEAD, TOUR_NOTICE_MINUTES, type TourAnswer, type TourInput } from "@liber/validators";
import { dateTime } from "../../lib/format";
import { clashAt, fromPacificClock, inTime, TOURED_DAYS, tourEnd, tourName, WAY_IN, type Busy, type Tour } from "../../lib/tour-times";
import { inTransaction, type Tx } from "../core/db";
import { AppError, conflict, invalid, notFound } from "../core/errors";
import { acceptDeal, addSystemLine, closedError, dealNames, requireOpen, type MyDeal } from "../deals/deals";
import { lockMyChatDeal } from "../messaging/deal";
import { notify } from "../notify/notify";

/**
 * A tour starts as a proposal of up to three times. Only the other person can accept one of them. There is at most one
 * open proposal and one agreed tour: a new proposal replaces the one before, and an agreed tour stands until a new
 * time is accepted, it is called off, or it is over. Every change adds a line to the chat and tells whoever did not
 * make it.
 */
export type Row = Prisma.TourGetPayload<object>;

/** Offers times. For a buyer who has not answered the invite yet, this is the answer: it accepts it. */
export async function proposeTour(userId: string, conversationId: string, { clientActionId, minutes, note, times }: TourInput) {
  return inTransaction(async (tx) => {
    const deal = await lockMyChatDeal(tx, userId, conversationId);
    const known = await tx.tour.findUnique({
      select: { id: true, proposedByUserId: true }, where: { conversationId_clientActionId: { clientActionId, conversationId } },
    });
    if (known) {
      if (known.proposedByUserId !== userId) throw conflict("Send these times again.");
      return known.id;
    }
    // Not before that: what was taken a minute ago must not be refused when only the answer got lost.
    const slots = momentsOf(times);
    if (deal.phase === "WAITING") await acceptDeal(tx, deal, { tell: false });
    else requireOpen(deal);
    const agreed = await tx.tour.findFirst({ select: { id: true }, where: { conversationId, startsAt: { in: slots }, status: "CONFIRMED" } });
    if (agreed) throw refused("You have agreed on this time already. Choose another one.");
    await tx.tour.updateMany({ data: { ...decided(userId), status: "REPLACED" }, where: { conversationId, status: "PROPOSED" } });
    const { id } = await tx.tour.create({
      data: { clientActionId, conversationId, durationMinutes: minutes, proposedByUserId: userId, slots },
      select: { id: true },
    });
    await addSystemLine(tx, conversationId, "TOUR_PROPOSED", userId, id);
    // What somebody writes is always a message, so that it can be reported, removed and found like any other.
    if (note) {
      await tx.message.create({
        data: { body: note, clientMessageId: crypto.randomUUID(), conversationId, kind: "FREE_TEXT", senderUserId: userId }, select: { id: true },
      });
    }
    await notify(tx, "TOUR_PROPOSED", deal.otherId, { ...await about(tx, deal, id), times: slots.length });
    return id;
  });
}

/** Accepts one of the times, says that none of them works, or takes back what stands. The same answer twice does no harm. */
export async function answerTour(userId: string, { conversationId, tourId }: { conversationId: string; tourId: string }, answer: TourAnswer) {
  await inTransaction(async (tx) => {
    const deal = await lockMyChatDeal(tx, userId, conversationId);
    const tour = await tx.tour.findFirst({ where: { conversationId, id: tourId } });
    if (!tour) throw notFound();
    if (isDone(tour, userId, answer)) return;
    const change = { conversationId, deal, mine: tour.proposedByUserId === userId, tour, userId };
    if (answer.answer === "confirm") await confirm(tx, change, new Date(answer.at));
    else if (answer.answer === "decline") await decline(tx, change);
    else await cancel(tx, change);
  });
}

type Change = { conversationId: string; deal: MyDeal; mine: boolean; tour: Row; userId: string };

/** This person already gave this answer; the reply to it got lost. */
function isDone(tour: Row, userId: string, answer: TourAnswer) {
  if (tour.decidedByUserId !== userId) return false;
  if (answer.answer === "confirm") return tour.status === "CONFIRMED" && tour.startsAt?.getTime() === Date.parse(answer.at);
  return tour.status === (answer.answer === "decline" ? "DECLINED" : "CANCELLED");
}

async function confirm(tx: Tx, { conversationId, deal, mine, tour, userId }: Change, at: Date) {
  requireOpen(deal);
  requireAnswerable(tour, mine);
  if (!tour.slots.some((slot) => slot.getTime() === at.getTime())) throw invalid("Choose one of the times.");
  if (at <= new Date()) throw conflict("This time has passed. Choose another one, or suggest new times.");
  // A tour that has begun took place. Only one that still lies ahead makes way for the new time.
  await tx.tour.updateMany({ data: { status: "DONE" }, where: { conversationId, startsAt: { lte: new Date() }, status: "CONFIRMED" } });
  await tx.tour.updateMany({ data: { ...decided(userId), status: "REPLACED" }, where: { conversationId, status: "CONFIRMED" } });
  await tx.tour.update({ data: { ...decided(userId), startsAt: at, status: "CONFIRMED" }, select: { id: true }, where: { id: tour.id } });
  await addSystemLine(tx, conversationId, "TOUR_CONFIRMED", userId, tour.id);
  await forgetReminder(tx, conversationId, userId);
  await notify(tx, "TOUR_CONFIRMED", deal.otherId, { ...await about(tx, deal, tour.id), when: dateTime(at) });
}

async function decline(tx: Tx, { conversationId, deal, mine, tour, userId }: Change) {
  requireOpen(deal);
  requireAnswerable(tour, mine);
  await tx.tour.update({ data: { ...decided(userId), status: "DECLINED" }, select: { id: true }, where: { id: tour.id } });
  await addSystemLine(tx, conversationId, "TOUR_DECLINED", userId, tour.id);
  await notify(tx, "TOUR_DECLINED", deal.otherId, { ...await about(tx, deal, tour.id), times: tour.slots.length });
}

/** Works on hold too: nobody should have to go to a tour because somebody else is being reviewed. */
async function cancel(tx: Tx, { conversationId, deal, mine, tour, userId }: Change) {
  if (deal.phase !== "OPEN") throw closedError(deal);
  if (tour.status !== "PROPOSED" && tour.status !== "CONFIRMED") throw conflict(CHANGED);
  if (tour.status === "PROPOSED" && !mine) throw new AppError("FORBIDDEN", "Only the person who suggested these times can take them back.");
  if (tour.status === "CONFIRMED" && tour.startsAt! <= new Date()) throw conflict("This tour has already started.");
  await tx.tour.update({ data: { ...decided(userId), status: "CANCELLED" }, select: { id: true }, where: { id: tour.id } });
  await addSystemLine(tx, conversationId, "TOUR_CANCELLED", userId, tour.id);
  await forgetReminder(tx, conversationId, userId);
  // Times nobody had agreed to are simply gone; the line in the chat is enough, and the bell no longer asks for an answer.
  if (!tour.startsAt) await tx.notification.deleteMany({ where: { eventKey: { in: [`TOUR_PROPOSED:${tour.id}`, `TOUR_WAITING:${tour.id}`] }, readAt: null, userId: deal.otherId } });
  if (tour.startsAt) await notify(tx, "TOUR_CANCELLED", deal.otherId, { ...await about(tx, deal, tour.id), when: dateTime(tour.startsAt) });
}

/** Nobody is told of what they did themselves, so what their own bell says about the tour before has to go here. */
const forgetReminder = (tx: Tx, conversationId: string, userId: string) =>
  tx.notification.deleteMany({ where: { about: conversationId, readAt: null, type: { in: ["TOUR_HELD", "TOUR_REMINDER"] }, userId } });

const CHANGED = "This tour has changed in the meantime.";
const decided = (userId: string) => ({ decidedAt: new Date(), decidedByUserId: userId });

function requireAnswerable(tour: Row, mine: boolean) {
  if (mine) throw new AppError("FORBIDDEN", "Only the other person can answer these times.");
  if (tour.status !== "PROPOSED") throw conflict(CHANGED);
}

async function about(tx: Tx, deal: MyDeal, tourId: string) {
  const names = (await dealNames(tx, [deal.inviteId])).get(deal.inviteId)!;
  return { conversationId: deal.conversationId, home: names.home, tourId, who: deal.role === "BUYER" ? names.buyer : names.seller };
}

const refused = (message: string) => invalid(message, { times: message });

function momentsOf(times: string[]) {
  const now = new Date();
  const latest = new Date(now.getTime() + TOUR_DAYS_AHEAD * 86_400_000);
  return times.map((shown) => {
    const at = fromPacificClock(shown);
    if (!at) throw refused("One of these times doesn't exist. Choose another one.");
    if (at <= now) throw refused("One of these times has passed. Choose a later one.");
    if (!inTime(at, now)) throw refused(`Choose times at least ${TOUR_NOTICE_MINUTES} minutes from now.`);
    if (at > latest) throw refused(`Choose times within the next ${TOUR_DAYS_AHEAD} days.`);
    return at;
  }).sort((one, other) => one.getTime() - other.getTime());
}

/**
 * The open proposal and the agreed tour of each of these chats, as this person sees them, and when a tour took place in
 * the last days. The caller has checked that the chats are theirs.
 */
export async function currentTours(viewerId: string, conversationIds: string[]) {
  const lately = new Date(Date.now() - TOURED_DAYS * 86_400_000);
  const rows = await prisma.tour.findMany({
    orderBy: { createdAt: "asc" },
    where: { conversationId: { in: conversationIds }, OR: [{ status: { in: ["PROPOSED", "CONFIRMED"] } }, { startsAt: { gt: lately }, status: "DONE" }] },
  });
  const [done, open] = [rows.filter(({ status }) => status === "DONE"), rows.filter(({ status }) => status !== "DONE")];
  const tours = await seenBy(viewerId, open);
  return new Map(conversationIds.map((id) => [id, {
    toured: done.filter(({ conversationId }) => conversationId === id).map(({ startsAt }) => startsAt!.toISOString()).sort().at(-1) ?? null,
    tours: tours.filter((_, index) => open[index]!.conversationId === id),
  }]));
}

/** How many of the newest tours come with every read: an older one that is over never changes again. */
const NEWEST = 20;

/** The tours of one chat: the newest ones and those that lines being shown are about. */
export async function toursIn(viewerId: string, conversationId: string, ids: string[]) {
  const [newest, named] = await Promise.all([
    prisma.tour.findMany({ orderBy: { createdAt: "desc" }, take: NEWEST, where: { conversationId } }),
    ids.length ? prisma.tour.findMany({ where: { conversationId, id: { in: ids } } }) : [],
  ]);
  return seenBy(viewerId, [...new Map([...newest, ...named].map((row) => [row.id, row])).values()]);
}

/** Tours as this person sees them, in the same order. The caller has checked that they are theirs. */
export async function seenBy(viewerId: string, rows: Row[]): Promise<Tour[]> {
  const waits = (row: Row) => row.status === "PROPOSED" && row.proposedByUserId !== viewerId;
  const who = (id: string | null) => (id === viewerId ? "me" : id ? "them" : null);
  // Only somebody who has to choose a time needs to know what else they have planned.
  const busy = rows.some(waits) ? await busyTimes(viewerId) : [];
  const ways = await waysIn(rows.filter(({ status }) => status === "CONFIRMED").map(({ conversationId }) => conversationId));
  return rows.map((row) => ({
    by: who(row.proposedByUserId)!,
    decidedBy: who(row.decidedByUserId),
    id: row.id,
    minutes: row.durationMinutes,
    slots: row.slots.map((slot) => {
      const clash = waits(row) ? clashAt(slot, row.durationMinutes, busy.filter(({ conversationId }) => conversationId !== row.conversationId)) : undefined;
      return { at: slot.toISOString(), ...(clash ? { clash: clash.name } : {}) };
    }),
    startsAt: row.startsAt?.toISOString() ?? null,
    status: row.status,
    ...(row.status === "CONFIRMED" && ways.has(row.conversationId) ? { wayIn: ways.get(row.conversationId)! } : {}),
  }));
}

/** What the seller of each of these chats wrote last about how to get in. It is one of their messages, so it goes when that is removed. */
async function waysIn(conversationIds: string[]) {
  if (!conversationIds.length) return new Map<string, string>();
  const rows = await prisma.$queryRaw<{ body: string; id: string }[]>`
    SELECT DISTINCT ON (message."conversationId") message."conversationId" AS id, message.body
    FROM public."Message" message JOIN public."Conversation" chat ON chat.id = message."conversationId" JOIN public."Invite" invite ON invite.id = chat."inviteId"
    WHERE message."conversationId" = ANY(${conversationIds}::uuid[]) AND message."senderUserId" = invite."sellerId" AND message.kind = 'FREE_TEXT'
      AND message."moderationStatus" <> 'REDACTED' AND starts_with(message.body, ${WAY_IN})
    ORDER BY message."conversationId", message.seq DESC`;
  return new Map(rows.map(({ body, id }) => [id, body.slice(WAY_IN.length).trim()]));
}

/** How many agreed tours somebody has ahead of them, and how many tours there have ever been, also those that came to nothing. */
export async function tourCounts(userId: string) {
  const [counts] = await prisma.$queryRaw<{ ahead: number; total: number }[]>`
    SELECT count(*)::integer AS total,
      (count(*) FILTER (WHERE tour.status = 'CONFIRMED' AND tour."startsAt" + make_interval(mins => tour."durationMinutes") > now()))::integer AS ahead
    FROM public."ConversationParticipant" me JOIN public."Tour" tour ON tour."conversationId" = me."conversationId"
    WHERE me."userId" = ${userId}::uuid`;
  return counts!;
}

/** The tours this person has agreed to and that are not over, in all their chats. */
export async function busyTimes(userId: string): Promise<(Busy & { conversationId: string })[]> {
  const now = new Date();
  const rows = await prisma.tour.findMany({
    orderBy: { startsAt: "asc" },
    select: { conversation: { select: { inviteId: true } }, conversationId: true, durationMinutes: true, startsAt: true },
    take: 200,
    where: { conversation: { participants: { some: { userId } } }, startsAt: { gt: new Date(now.getTime() - 2 * 3_600_000) }, status: "CONFIRMED" },
  });
  const current = rows.filter(({ durationMinutes, startsAt }) => tourEnd(startsAt!, durationMinutes) > now);
  if (!current.length) return [];
  const names = await dealNames(prisma, current.map(({ conversation }) => conversation.inviteId));
  return current.map(({ conversation, conversationId, durationMinutes, startsAt }) => {
    const { buyer, buyerId, home } = names.get(conversation.inviteId)!;
    return { at: startsAt!.toISOString(), conversationId, minutes: durationMinutes, name: tourName(buyerId === userId ? "BUYER" : "SELLER", { home, person: buyer }) };
  });
}
