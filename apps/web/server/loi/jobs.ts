import { endTime } from "../../lib/format";
import { dealNames } from "../deals/deals";
import { featureOn } from "../features";
import { eachDue, type Job } from "../jobs/job";
import { notify } from "../notify/notify";
import { expireLetter } from "./change";
import { isCounter, versionsIn } from "./thread";

/** How many hours before the end the person whose turn it is hears about it once more. */
const REMIND_AT = [24, 4];

/** Until this has run, a letter whose time is up already counts as expired everywhere; this closes it and tells both people. */
const expire = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ id: string }[]>`
  SELECT letter.id::text AS id FROM public."LoiNegotiation" letter
  JOIN public."LoiRevision" version ON version.id = letter."currentRevisionId"
  JOIN public."Conversation" conversation ON conversation.id = letter."conversationId"
  WHERE letter."closedAt" IS NULL AND version."responseDeadline" <= timezone('utc', now()) AND letter.id <> ALL (${skip}::uuid[])
  ORDER BY version."responseDeadline" LIMIT 1 FOR NO KEY UPDATE OF conversation SKIP LOCKED`,
async (tx, { id }) => {
  // The conversation first, like everybody else, and then the letter as it is once that is held.
  const letter = await tx.loiNegotiation.findUnique({
    select: { buyerUserId: true, conversationId: true, currentRevisionId: true, currentSequence: true, id: true, inviteId: true, sellerUserId: true },
    where: { closedAt: null, currentRevision: { responseDeadline: { lte: new Date() } }, id },
  });
  if (!letter) return false;
  await expireLetter(tx, letter, { quietly: !featureOn("LOI", letter.buyerUserId, letter.sellerUserId) });
});

type Due = { buyersTurn: boolean; conversationId: string; hours: number; id: string; inviteId: string; revision: number; until: Date };

/**
 * Each reminder goes out at its mark, or as soon after it as the person can answer again, until the next mark. A late one is
 * as right as one in time, because it names the end.
 */
const remind = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<Due[]>`
  WITH due AS MATERIALIZED (
    SELECT letter.id, letter."conversationId", letter."currentSequence", version."responseDeadline", mark.hours
    FROM public."LoiNegotiation" letter JOIN public."LoiRevision" version ON version.id = letter."currentRevisionId"
    JOIN unnest(${REMIND_AT}::integer[], ${[...REMIND_AT.slice(1), 0]}::integer[]) AS mark(hours, down_to) ON version."responseDeadline" <= timezone('utc', now()) + make_interval(hours => mark.hours)
      AND version."responseDeadline" > timezone('utc', now()) + make_interval(hours => mark.down_to)
    WHERE letter."closedAt" IS NULL AND letter.id <> ALL (${skip}::uuid[]))
  SELECT letter.id::text, letter."inviteId", letter."conversationId"::text, letter."currentSequence" AS revision, letter.status = 'AWAITING_BUYER_RESPONSE' AS "buyersTurn",
    due.hours, due."responseDeadline" AS until
  FROM due JOIN public."LoiNegotiation" letter ON letter.id = due.id AND letter."closedAt" IS NULL AND letter."currentSequence" = due."currentSequence"
  CROSS JOIN LATERAL (SELECT 1 FROM app_private.deals WHERE conversation_id = due."conversationId" AND phase = 'OPEN' AND hold IS NULL OFFSET 0) deal
  WHERE NOT EXISTS (
    SELECT 1 FROM public."Notification" told
    WHERE told."userId" = CASE letter.status WHEN 'AWAITING_BUYER_RESPONSE' THEN letter."buyerUserId" ELSE letter."sellerUserId" END
      AND told."eventKey" = 'LOI_EXPIRING:' || letter.id || ':' || letter."currentSequence" || ':' || due.hours)
  ORDER BY due."responseDeadline" LIMIT 1 FOR NO KEY UPDATE OF letter SKIP LOCKED`,
async (tx, { buyersTurn, conversationId, hours, id, inviteId, revision, until }) => {
  const { buyer, buyerId, home, seller, sellerId } = (await dealNames(tx, [inviteId])).get(inviteId)!;
  if (!featureOn("LOI", buyerId, sellerId)) return false;
  const versions = await versionsIn(tx, conversationId);
  await notify(tx, "LOI_EXPIRING", buyersTurn ? buyerId : sellerId, {
    answerBy: endTime(until), conversationId, counter: isCounter(versions, versions.at(-1)!), exchangeId: versions[0]!.letterId, home, hours, negotiationId: id, revision,
    who: buyersTurn ? seller : buyer,
  });
});

/** Days until both are asked for the first time, and until they are asked once more. After that nobody asks again. */
const ASK = { after: 7, again: 30 };
/** For letters that say no day for the closing in a way this can read. */
const USUAL_CLOSING = 45;

/**
 * Contract, escrow and closing happen elsewhere, so when neither of the two has said how it went, both are asked: a week after
 * they agreed, and a week after the day their closing was planned for. The home stays taken and the buyer stays away until somebody says it.
 */
const checkIn = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<{ conversationId: string; id: string; inviteId: string; round: number }[]>`
  WITH agreed AS (
    SELECT letter.id, letter."buyerUserId", (letter."contractAt" IS NOT NULL)::integer * 2 AS stage, CASE WHEN letter."contractAt" IS NULL THEN letter."closedAt" + make_interval(days => ${ASK.after}::integer)
      ELSE letter."contractAt" + make_interval(days => ${ASK.after}::integer + CASE WHEN jsonb_typeof(version.terms -> 'closingDays') = 'number' THEN (version.terms ->> 'closingDays')::numeric::integer ELSE ${USUAL_CLOSING}::integer END) END AS first
    FROM public."LoiNegotiation" letter JOIN public."LoiRevision" version ON version.id = letter."currentRevisionId"
    WHERE letter.status = 'TERMS_ALIGNED' AND letter."saleClosedAt" IS NULL AND letter."fellThroughAt" IS NULL AND letter.id <> ALL (${skip}::uuid[]))
  SELECT letter.id::text, letter."inviteId", letter."conversationId"::text, agreed.stage + turn.number AS round
  FROM agreed JOIN (VALUES (1, 0), (2, ${ASK.again}::integer)) AS turn(number, days) ON timezone('utc', now()) >= agreed.first + make_interval(days => turn.days)
    AND timezone('utc', now()) < agreed.first + make_interval(days => turn.days + ${ASK.again}::integer)
  JOIN public."LoiNegotiation" letter ON letter.id = agreed.id
  JOIN app_private.deals deal ON deal.conversation_id = letter."conversationId" AND deal.phase = 'OPEN' AND deal.hold IS NULL
  WHERE NOT EXISTS (
    SELECT 1 FROM public."Notification" told WHERE told."userId" IN (letter."buyerUserId", letter."sellerUserId") AND told."eventKey" = 'LOI_CHECK_IN:' || letter.id || ':' || (agreed.stage + turn.number))
  ORDER BY agreed.first LIMIT 1 FOR NO KEY UPDATE OF letter SKIP LOCKED`,
async (tx, { conversationId, id, inviteId, round }) => {
  const { buyerId, home, sellerId } = (await dealNames(tx, [inviteId])).get(inviteId)!;
  if (!featureOn("LOI", buyerId, sellerId)) return false;
  const [first] = await versionsIn(tx, conversationId);
  for (const userId of [buyerId, sellerId]) await notify(tx, "LOI_CHECK_IN", userId, { conversationId, exchangeId: first!.letterId, home, negotiationId: id, round });
});

/** Closing letters nobody answered, reminding people before that happens, and asking what became of the ones they agreed on. */
export const jobs: Job[] = [
  { every: 5, name: "Expire letters of intent", run: async ({ deadline }) => ({ expired: await expire(deadline) }) },
  { every: 5, name: "Remind people of letters", run: async ({ deadline }) => ({ reminded: await remind(deadline) }) },
  { every: 60, name: "Ask how agreed sales stand", run: async ({ deadline }) => ({ asked: await checkIn(deadline) }) },
];
