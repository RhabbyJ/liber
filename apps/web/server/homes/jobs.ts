import { prisma, Prisma } from "@liber/db";
import type { Tx } from "../core/db";
import { addSystemLine, dealNames } from "../deals/deals";
import { eachDue, type Job } from "../jobs/job";
import { notify } from "../notify/notify";

/** Minutes nobody has touched a home before its new price is told, so that a slip of the finger is corrected first. */
const SETTLED = 10;

/** `before` is what the buyer last heard, null when the home had no price yet. `amount` is the new one as it is stored. */
type News = { amount: string; before: number | null; conversationId: string; id: string; muted: boolean; talking: boolean };

/**
 * Open invites and chats whose home has another price than the buyer last heard of. What they know is the last price told
 * there, or the one the invite came with. While a deal is on hold nothing is said; that follows once it goes on.
 */
const OUTDATED = Prisma.sql`
  FROM public."SellerProperty" home
  JOIN app_private.deals deal ON deal.property_id = home.id AND deal.phase <> 'ENDED' AND deal.hold IS NULL
  JOIN public."Conversation" talk ON talk.id = deal.conversation_id AND talk."createdAt" < home."updatedAt"
  JOIN public."ConversationParticipant" buyer ON buyer."conversationId" = talk.id AND buyer."userId" = deal.buyer_id
  CROSS JOIN LATERAL (SELECT nullif(coalesce(
    (SELECT line."refId" FROM public."Message" line WHERE line."conversationId" = talk.id AND line.event = 'PRICE_CHANGED' ORDER BY line.seq DESC LIMIT 1),
    talk."propertySnapshot"->>'price')::numeric, 0) AS price) known -- until 2026-12 an invite about a home without a price said 0
  WHERE home.price IS NOT NULL AND home.price IS DISTINCT FROM known.price AND home."updatedAt" < timezone('utc', now()) - make_interval(mins => ${SETTLED}::integer)`;

/** The next in the list whose buyer has still not heard. */
async function nextNews(tx: Tx, waiting: string[]) {
  // A run that hangs may overlap with the next one. Whoever looks before the other is done would tell the same price again.
  const [{ mine }] = await tx.$queryRaw<[{ mine: boolean }]>`SELECT pg_try_advisory_xact_lock(hashtextextended('tell new prices', 0)) AS mine`;
  for (let id = mine && waiting.shift(); id; id = waiting.shift() ?? false) {
    const news = await tx.$queryRaw<News[]>`
      SELECT deal.invite_id AS id, talk.id::text AS "conversationId", trim_scale(home.price)::text AS amount, known.price::float8 AS before,
        buyer."mutedAt" IS NOT NULL AS muted, deal.phase = 'OPEN' AS talking
      ${OUTDATED} AND deal.invite_id = ${id} FOR NO KEY UPDATE OF talk SKIP LOCKED`;
    if (news.length) return news;
  }
  return [];
}

/** In the chat, and in the bell unless they have muted it. All deals are looked through only once, because that takes longest. */
async function tellPrices(deadline: number) {
  const found = await prisma.$queryRaw<{ id: string }[]>`SELECT deal.invite_id AS id ${OUTDATED} ORDER BY home."updatedAt", talk.id`;
  const waiting = found.map(({ id }) => id);
  return eachDue(deadline, (tx) => nextNews(tx, waiting), async (tx, { amount, before, conversationId, id, muted, talking }) => {
    const deal = (await dealNames(tx, [id])).get(id)!;
    const line = await addSystemLine(tx, conversationId, "PRICE_CHANGED", deal.sellerId, amount);
    if (!muted) await notify(tx, "PRICE_CHANGED", deal.buyerId, { ...deal, before, line, price: Number(amount), talking });
  });
}

export const jobs: Job[] = [
  { every: 5, name: "Tell buyers of new prices", run: async ({ deadline }) => ({ told: await tellPrices(deadline) }) },
];
