import { dateTime } from "../../lib/format";
import { dealNames } from "../deals/deals";
import { eachDue, type Job } from "../jobs/job";
import { notify } from "../notify/notify";

/**
 * Tells both people a day before their tour. Somebody who agreed to it only a few hours earlier does not need that.
 * On hold they hear, however late it is, not to count on it, and once the hold is over the reminder says that it is on again.
 */
const remind = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ again: boolean; held: boolean; id: string; inviteId: string; startsAt: Date }[]>`
  WITH due AS MATERIALIZED (
    SELECT id, "conversationId", "startsAt", "decidedAt" <= "startsAt" - interval '30 hours' AS early FROM public."Tour"
    WHERE status = 'CONFIRMED' AND "startsAt" > now() AND "startsAt" <= now() + interval '24 hours' AND id <> ALL (${skip}::uuid[]))
  SELECT tour.id::text, tour."startsAt", deal.invite_id AS "inviteId", deal.held, told.held AS again
  FROM due JOIN public."Tour" tour ON tour.id = due.id AND tour.status = 'CONFIRMED'
  CROSS JOIN LATERAL (SELECT invite_id, buyer_id, hold IS NOT NULL AS held FROM app_private.deals WHERE conversation_id = due."conversationId" AND phase = 'OPEN' OFFSET 0) deal
  CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM public."Notification" WHERE "userId" = deal.buyer_id AND "eventKey" = 'TOUR_HELD:' || due.id) AS held) told
  WHERE (deal.held OR told.held OR due.early) AND NOT EXISTS (
    SELECT 1 FROM public."Notification" said WHERE said."userId" = deal.buyer_id AND said."eventKey" = ANY (
      CASE WHEN deal.held THEN ARRAY['TOUR_HELD:' || due.id] WHEN told.held THEN ARRAY['TOUR_REMINDER:' || due.id || ':again']
        ELSE ARRAY['TOUR_REMINDER:' || due.id, 'TOUR_REMINDER:' || due.id || ':again'] END))
  ORDER BY due."startsAt" LIMIT 1 FOR NO KEY UPDATE OF tour SKIP LOCKED`,
async (tx, { again, held, id: tourId, inviteId, startsAt }) => {
  const { buyerId, conversationId, home, sellerId } = (await dealNames(tx, [inviteId])).get(inviteId)!;
  const about = { again, conversationId, home, tourId, when: dateTime(startsAt) };
  for (const userId of [buyerId, sellerId]) await notify(tx, held ? "TOUR_HELD" : "TOUR_REMINDER", userId, about);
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

export const jobs: Job[] = [
  { every: 10, name: "Remind of tours", run: async ({ deadline }) => ({ reminded: await remind(deadline) }) },
  { every: 10, name: "Close past tours", run: async ({ deadline }) => ({ closed: await close(deadline) }) },
];
