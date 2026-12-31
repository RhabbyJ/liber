import { prisma } from "@liber/db";
import { SILENT_DAYS } from "../../components/messaging/next-step";
import { dateTime, endTime } from "../../lib/format";
import { dealNames, dealState, findDeals, findMyDeal, lockDeals } from "../deals/deals";
import { featureOn } from "../features";
import { eachDue, type Job } from "../jobs/job";
import { notify, queueMail } from "../notify/notify";
import { archived } from "./unread";

/** A tour on hold is told so many hours before it. */
const HELD_HOURS = 48;

/**
 * Tells both people a day before their tour. Somebody who agreed to it only a few hours earlier does not need that.
 * On hold they hear two days before, or however late it is, not to count on it, and once the hold is over the reminder says that it is on again.
 * What they heard last decides, because a chat can be on hold twice.
 */
const remind = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ held: boolean; id: string; last: "TOUR_HELD" | "TOUR_REMINDER" | null; inviteId: string; startsAt: Date }[]>`
  WITH due AS MATERIALIZED (
    SELECT id, "conversationId", "startsAt", "startsAt" <= now() + interval '24 hours' AND "decidedAt" <= "startsAt" - interval '30 hours' AS early FROM public."Tour"
    WHERE status = 'CONFIRMED' AND "startsAt" > now() AND "startsAt" <= now() + make_interval(hours => ${HELD_HOURS}::integer) AND id <> ALL (${skip}::uuid[]))
  SELECT tour.id::text, tour."startsAt", deal.invite_id AS "inviteId", deal.held, told.last
  FROM due JOIN public."Tour" tour ON tour.id = due.id AND tour.status = 'CONFIRMED'
  CROSS JOIN LATERAL (SELECT invite_id, buyer_id, hold IS NOT NULL AS held FROM app_private.deals WHERE conversation_id = due."conversationId" AND phase = 'OPEN' OFFSET 0) deal
  CROSS JOIN LATERAL (SELECT (
    SELECT said.type FROM public."Notification" said
    WHERE said."userId" = deal.buyer_id AND said.type IN ('TOUR_HELD', 'TOUR_REMINDER') AND split_part(said."eventKey", ':', 2) = due.id::text
    ORDER BY said."createdAt" DESC LIMIT 1) AS last) told
  WHERE CASE WHEN deal.held THEN told.last IS DISTINCT FROM 'TOUR_HELD' ELSE told.last = 'TOUR_HELD' OR (told.last IS NULL AND due.early) END
  ORDER BY due."startsAt" LIMIT 1 FOR NO KEY UPDATE OF tour SKIP LOCKED`,
async (tx, { held, id: tourId, inviteId, last, startsAt }) => {
  const { buyerId, conversationId, home, sellerId } = (await dealNames(tx, [inviteId])).get(inviteId)!;
  const about = { at: held || last ? Date.now() : undefined, conversationId, home, tourId, when: dateTime(startsAt) };
  for (const userId of [buyerId, sellerId]) await notify(tx, held ? "TOUR_HELD" : "TOUR_REMINDER", userId, about);
});

/**
 * Whoever should pick a time hears it once more: a day before the first of them, or halfway there when they were suggested
 * later than two days before it.
 */
const remindToPick = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ first: Date; id: string; inviteId: string; times: number; userId: string }[]>`
  WITH due AS MATERIALIZED (
    SELECT tour.id, tour."conversationId", time.next, time.times FROM public."Tour" tour
    CROSS JOIN LATERAL (SELECT min(slot) AS first, min(slot) FILTER (WHERE slot > now()) AS next, (count(*) FILTER (WHERE slot > now()))::integer AS times FROM unnest(tour.slots) slot) time
    WHERE tour.status = 'PROPOSED' AND time.next IS NOT NULL AND tour.id <> ALL (${skip}::uuid[])
      AND now() >= greatest(time.first - interval '24 hours', tour."createdAt" + (time.first - tour."createdAt") / 2))
  SELECT tour.id::text, due.next AS first, due.times, deal.invite_id AS "inviteId", deal.reader::text AS "userId"
  FROM due JOIN public."Tour" tour ON tour.id = due.id AND tour.status = 'PROPOSED'
  CROSS JOIN LATERAL (
    SELECT invite_id, CASE tour."proposedByUserId" WHEN buyer_id THEN seller_id ELSE buyer_id END AS reader
    FROM app_private.deals WHERE conversation_id = due."conversationId" AND phase = 'OPEN' AND hold IS NULL OFFSET 0) deal
  WHERE NOT EXISTS (SELECT 1 FROM public."Notification" told WHERE told."userId" = deal.reader AND told."eventKey" = 'TOUR_WAITING:' || due.id)
  ORDER BY due.next LIMIT 1 FOR NO KEY UPDATE OF tour SKIP LOCKED`,
async (tx, { first, id: tourId, inviteId, times, userId }) => {
  const { conversationId, home } = (await dealNames(tx, [inviteId])).get(inviteId)!;
  await notify(tx, "TOUR_WAITING", userId, { conversationId, home, times, tourId, when: dateTime(first) });
});

/**
 * Agreed tours whose time is over are done, and times nobody has answered are gone. Pages already show both that way.
 * Both people are asked how to go on, or hear that nothing came of the times, if they can still write, and not days later
 * because this did not run.
 */
const close = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ conversationId: string; id: string; lately: boolean; times: number; took: boolean }[]>`
  UPDATE public."Tour" tour SET status = (CASE WHEN past.status = 'CONFIRMED' THEN 'DONE' ELSE 'CANCELLED' END)::public."TourStatus",
    "decidedAt" = coalesce(tour."decidedAt", now()), "updatedAt" = now()
  FROM (
    SELECT id, status FROM public."Tour"
    WHERE ((status = 'CONFIRMED' AND "startsAt" + make_interval(mins => "durationMinutes") <= now()) OR (status = 'PROPOSED' AND now() >= ALL (slots)))
      AND id <> ALL (${skip}::uuid[])
    ORDER BY "createdAt" LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED) past
  WHERE tour.id = past.id
  RETURNING tour.id::text, tour."conversationId"::text, tour.status = 'DONE' AS took, cardinality(tour.slots)::integer AS times,
    coalesce(tour."startsAt" + make_interval(mins => tour."durationMinutes"), (SELECT max(slot) FROM unnest(tour.slots) slot)) > now() - interval '2 days' AS lately`,
async (tx, { conversationId, id: tourId, lately, times, took }) => {
  if (!lately) return;
  const [open] = await tx.$queryRaw<{ id: string }[]>`
    SELECT invite_id AS id FROM app_private.deals WHERE conversation_id = ${conversationId}::uuid AND phase = 'OPEN' AND hold IS NULL`;
  if (!open) return;
  const { buyer, buyerId, home, seller, sellerId } = (await dealNames(tx, [open.id])).get(open.id)!;
  for (const [userId, who] of [[buyerId, seller], [sellerId, buyer]] as const) {
    if (took) await notify(tx, "TOUR_DONE", userId, { conversationId, home, tourId, who });
    else await notify(tx, "TOUR_MISSED", userId, { conversationId, home, times, tourId, who });
  }
});

/**
 * Tells the other person that a chat is on hold, and that it goes on. A hold has many causes (a hidden profile, a home that has to be
 * verified again, a seller account in review), and each comes and goes in a place of its own, so this compares how a chat stands with
 * what the bell has said last. It says the same whatever the cause and never whose it is. Whoever it is about has been told the
 * reason itself, and is left out. What ends a chat, such as a block or a suspension, is never a hold.
 *
 * Whoever has a letter open there gets a mail. The one about a tour of the next days comes from remind(), and then nothing else is said.
 */
async function tellHolds(deadline: number) {
  // Everybody at once: no index knows what the bell has said about holds, so asking for one after the other would read all lines each time.
  const due = await prisma.$queryRaw<{ id: string }[]>`
    WITH said AS (
      SELECT DISTINCT ON ("userId", about) "userId", about, type = 'DEAL_HELD' AS held FROM public."Notification"
      WHERE type IN ('DEAL_HELD', 'DEAL_RESUMED') ORDER BY "userId", about, "createdAt" DESC)
    SELECT DISTINCT deal.invite_id AS id FROM app_private.deals deal
    CROSS JOIN LATERAL (VALUES (deal.buyer_id, deal.hold = 'BUYER'), (deal.seller_id, deal.hold IN ('HOME', 'SELLER'))) AS side(user_id, is_theirs)
    LEFT JOIN said ON said."userId" = side.user_id AND said.about = deal.conversation_id::text
    WHERE deal.phase = 'OPEN' AND coalesce(said.held, false) <> (deal.hold IS NOT NULL) AND side.is_theirs IS NOT TRUE`;
  return eachDue(deadline, async () => due.splice(0, 1), async (tx, { id: inviteId }) => {
    await lockDeals(tx, [inviteId]);
    const [deal] = await findDeals(tx, [inviteId]);
    if (deal?.phase !== "OPEN") return false;
    const { buyerId, conversationId, sellerId } = deal;
    const [now, names] = [new Date(), (await dealNames(tx, [inviteId])).get(inviteId)!];
    const letter = featureOn("LOI", buyerId, sellerId) ? await tx.loiNegotiation.findFirst({
      select: { currentRevision: { select: { responseDeadline: true } }, id: true }, where: { closedAt: null, conversationId, currentRevision: { responseDeadline: { gt: now } } },
    }) : null;
    const tour = await tx.tour.count({ where: { conversationId, startsAt: { gt: now, lte: new Date(now.getTime() + HELD_HOURS * 3_600_000) }, status: "CONFIRMED" } });
    let told = 0;
    for (const [userId, who] of [[buyerId, names.seller], [sellerId, names.buyer]] as const) {
      const state = dealState(await findMyDeal(tx, userId, { inviteId }));
      const isHeld = state.kind === "hold";
      const last = await tx.notification.findFirst({ orderBy: { createdAt: "desc" }, select: { type: true }, where: { about: conversationId, type: { in: ["DEAL_HELD", "DEAL_RESUMED"] }, userId } });
      if ((last?.type === "DEAL_HELD") === isHeld || (isHeld && (state.cause || (tour && !letter)))) continue;
      const answerBy = letter ? endTime(letter.currentRevision!.responseDeadline) : null;
      const about = { answerBy, at: now.getTime(), conversationId, home: names.home };
      if (isHeld) await notify(tx, "DEAL_HELD", userId, about);
      else await notify(tx, "DEAL_RESUMED", userId, { ...about, who });
      if (letter) {
        await queueMail(tx, {
          data: { answerBy }, eventKey: `${isHeld ? "DEAL_HELD" : "DEAL_RESUMED"}:${conversationId}:${about.at}`, href: `/messages/${conversationId}`, kind: isHeld ? "LETTER_HELD" : "LETTER_RESUMED", subjectId: letter.id, userId,
        });
      }
      told += 1;
    }
    return told > 0;
  });
}

/** After so many days it is too late to say it: whoever has not answered until then does not want to. */
const SILENT_UNTIL = 10;

/**
 * Whoever has not answered the last message for some days hears once that somebody waits, unless something else is going on
 * between the two (times for a tour, a letter, terms they agreed on), which has reminders of its own, or they want no word from
 * this chat. Once in each silence, which ends with what they write or do.
 */
const remindToAnswer = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ id: string; inviteId: string; since: number; userId: string }[]>`
  WITH quiet AS MATERIALIZED (
    SELECT conversation.id, conversation."lastMessageAt" AS at, line."senderUserId" AS asker FROM public."Conversation" conversation
    JOIN public."Message" line ON line."conversationId" = conversation.id AND line.seq = conversation."lastSeq" AND line.kind <> 'SYSTEM' AND line."moderationStatus" <> 'REDACTED'
    WHERE conversation."lastMessageAt" <= timezone('utc', now()) - make_interval(days => ${SILENT_DAYS}::integer)
      AND conversation."lastMessageAt" > timezone('utc', now()) - make_interval(days => ${SILENT_UNTIL}::integer) AND conversation.id <> ALL (${skip}::uuid[]))
  SELECT quiet.id::text, deal.invite_id AS "inviteId", me."userId"::text AS "userId", own.since
  FROM quiet JOIN public."ConversationParticipant" me ON me."conversationId" = quiet.id AND me."userId" <> quiet.asker AND me."mutedAt" IS NULL AND NOT ${archived}
  CROSS JOIN LATERAL (SELECT invite_id FROM app_private.deals WHERE conversation_id = quiet.id AND phase = 'OPEN' AND hold IS NULL OFFSET 0) deal
  CROSS JOIN LATERAL (
    SELECT coalesce(max(line.seq), 0) AS since FROM public."Message" line WHERE line."conversationId" = quiet.id AND coalesce(line."senderUserId", line."actorUserId") = me."userId") own
  WHERE NOT EXISTS (SELECT 1 FROM public."Notification" told WHERE told."userId" = me."userId" AND told."eventKey" = 'DEAL_SILENT:' || quiet.id || ':' || own.since)
    AND NOT EXISTS (SELECT 1 FROM public."Tour" tour WHERE tour."conversationId" = quiet.id AND CASE tour.status
      WHEN 'CONFIRMED' THEN tour."startsAt" + make_interval(mins => tour."durationMinutes") > now() WHEN 'PROPOSED' THEN now() < ANY (tour.slots) ELSE false END)
    AND NOT EXISTS (
      SELECT 1 FROM public."LoiNegotiation" letter JOIN public."LoiRevision" version ON version.id = letter."currentRevisionId"
      WHERE letter."conversationId" = quiet.id AND CASE letter.status WHEN 'TERMS_ALIGNED' THEN letter."fellThroughAt" IS NULL ELSE letter."closedAt" IS NULL AND version."responseDeadline" > timezone('utc', now()) END)
  ORDER BY quiet.at LIMIT 1 FOR NO KEY UPDATE OF me SKIP LOCKED`,
async (tx, { id: conversationId, inviteId, since, userId }) => {
  const { buyer, buyerId, home, seller } = (await dealNames(tx, [inviteId])).get(inviteId)!;
  await notify(tx, "DEAL_SILENT", userId, { conversationId, home, since, who: userId === buyerId ? seller : buyer });
});

export const jobs: Job[] = [
  { every: 10, name: "Remind of tours", run: async ({ deadline }) => ({ reminded: await remind(deadline) }) },
  { every: 10, name: "Remind people to pick a tour time", run: async ({ deadline }) => ({ reminded: await remindToPick(deadline) }) },
  { every: 10, name: "Close past tours", run: async ({ deadline }) => ({ closed: await close(deadline) }) },
  { every: 10, name: "Tell people of holds", run: async ({ deadline }) => ({ told: await tellHolds(deadline) }) },
  { every: 60, name: "Remind people to answer", run: async ({ deadline }) => ({ reminded: await remindToAnswer(deadline) }) },
];
