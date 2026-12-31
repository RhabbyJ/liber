import type { LoiRole } from "@liber/validators";
import type { LetterState } from "../../components/loi/types";
import { endTime } from "../../lib/format";
import { firstName } from "../../lib/person";
import type { Tx } from "../core/db";
import { AppError, conflict, notFound } from "../core/errors";
import { addSystemLine, closedError, dealNames, findDeals, lockMyDeal, type MyDeal } from "../deals/deals";
import { notify } from "../notify/notify";
import { stateOf } from "./state";
import { isCounter, refOf, threadOf, versionsIn, type Letter, type Thread } from "./thread";

// What every change to a letter has in common. Locks are taken in the order invite, conversation, letter.

/** What the person had in front of them, and a key that makes the same press harmless when it arrives twice. */
export type Seen = { actionId: string; letterId: string; sequence: number };

type Locked = { deal: MyDeal; state: LetterState; thread: Thread };

/** Holds the deal and its letters still until the transaction ends, then reads them as they are now. */
export async function lockThread(tx: Tx, viewerId: string, letterId: string): Promise<Locked> {
  const [found] = await tx.$queryRaw<{ conversationId: string }[]>`
    SELECT "conversationId"::text AS "conversationId" FROM public."LoiNegotiation"
    WHERE id = ${letterId}::uuid AND ${viewerId}::uuid IN ("buyerUserId", "sellerUserId")`;
  if (!found) throw notFound();
  const deal = await lockMyDeal(tx, viewerId, found);
  await tx.$queryRaw`SELECT 1 FROM public."LoiNegotiation" WHERE "conversationId" = ${found.conversationId}::uuid ORDER BY attempt FOR NO KEY UPDATE`;
  const thread = await threadOf(tx, viewerId, { letterId });
  return { deal, state: stateOf(thread.letter, thread.role), thread };
}

/** The letter this press already led to. The same key for something else is refused. */
export async function doneBefore(tx: Tx, { conversationId }: Letter, { actionId, by, types }: { actionId: string; by: string; types: string[] }) {
  const event = await tx.loiEvent.findFirst({
    select: { actorUserId: true, negotiationId: true, type: true }, where: { clientActionId: actionId, negotiation: { conversationId } },
  });
  if (!event) return null;
  if (event.actorUserId !== by || !types.includes(event.type)) throw conflict("This was already answered. Here is how it stands now.");
  return event.negotiationId;
}

/**
 * Puts what did not happen in front of every refusal: "Your counter was not submitted. Amy withdrew the LOI." The page
 * comes back at once and may no longer have the button that was pressed, so the words have to stand on their own.
 */
export async function orSay<T>(failed: string, check: () => Promise<T>): Promise<T> {
  try {
    return await check();
  } catch (error) {
    if (!(error instanceof AppError) || error.code === "NOT_FOUND") throw error;
    const { code, errors, message, retryAfter, status } = error;
    throw new AppError(code, `${failed} ${message}`, { cause: error, errors, retryAfter, status });
  }
}

// `who` is always the other person's name.

/** Nobody answers, counters or takes back something they have not seen. */
export function requireSeen({ letter, role, versions }: Thread, { letterId, sequence }: Seen, who: string) {
  if (letter.id === letterId && letter.currentSequence === sequence) return;
  throw conflict(versions.at(-1)?.author === role ? "You sent a newer version from another tab or device." : `${firstName({ name: who })} sent a new version. Here it is.`);
}

/** Refuses once the chat is over, and during a hold unless `evenOnHold`: a review takes nobody's no away. */
export function requireGoing(deal: MyDeal, who: string, { evenOnHold = false } = {}) {
  if (deal.phase === "OPEN" && (!deal.hold || evenOnHold)) return;
  const { code, message, status } = closedError(deal);
  throw new AppError(code, message.replace("The other person", firstName({ name: who })), { status });
}

/** Why this side cannot answer the letter now, in words. */
export function notNow({ deal, state, thread: { role, versions } }: Locked, who: string) {
  const [name, newest] = [firstName({ name: who }), versions.at(-1)];
  const isOwn = newest?.author === role;
  switch (state) {
    case "aligned":
    case "contract":
    case "sold": return conflict(`You and ${name} agreed on the terms. They can't be changed anymore.`);
    case "declined": return conflict(isOwn ? `${name} declined the LOI.` : "You declined the LOI.");
    case "expired": return new AppError("LETTER_EXPIRED", `The time to reply ended ${endTime(newest!.deadline)}. The same terms can be proposed again.`, { status: 409 });
    case "fell": return conflict("These terms fell through. The buyer can start a new LOI.");
    case "mine": return conflict(`${name} answered first. Here is their version.`);
    case "stopped":
      requireGoing(deal, who);
      return conflict("This LOI has ended.");
    case "theirs": return conflict(`It is ${name}'s turn to answer.`);
    case "unsent": return conflict("This LOI has not been submitted yet.");
    case "withdrawn": return conflict(isOwn ? "You withdrew the LOI." : `${name} withdrew the LOI.`);
  }
}

/** What a notice tells of whoever does something in this role, and the name of the other one. */
export async function namesFor(tx: Tx, { inviteId }: Pick<Letter, "inviteId">, role: LoiRole) {
  const { buyer, conversationId, home, seller } = (await dealNames(tx, [inviteId])).get(inviteId)!;
  const [who, other] = role === "BUYER" ? [buyer, seller] : [seller, buyer];
  return { about: { conversationId, home, who }, other };
}

/** Closes a letter nobody answered in time. Both are told, unless one of them is just about to submit the next one. */
export async function expireLetter(tx: Tx, letter: Pick<Letter, "buyerUserId" | "conversationId" | "currentRevisionId" | "currentSequence" | "id" | "inviteId" | "sellerUserId">, { quietly = false } = {}) {
  const { buyerUserId, conversationId, currentRevisionId, currentSequence, id, sellerUserId } = letter;
  await tx.loiNegotiation.update({ data: { closedAt: new Date(), closedReason: "RESPONSE_EXPIRED", status: "EXPIRED" }, select: { id: true }, where: { id } });
  await tx.loiEvent.create({ data: { clientActionId: crypto.randomUUID(), negotiationId: id, revisionId: currentRevisionId, type: "EXPIRED" }, select: { id: true } });
  const versions = await versionsIn(tx, conversationId);
  const version = versions.at(-1)!;
  await addSystemLine(tx, conversationId, "LOI_EXPIRED", null, refOf(id, version.number));
  if (quietly) return;
  const { about: { home } } = await namesFor(tx, letter, "BUYER");
  const [deal] = await findDeals(tx, [letter.inviteId]);
  const facts = { conversationId, counter: isCounter(versions, version), held: Boolean(deal?.hold), exchangeId: versions[0]!.letterId, home, negotiationId: id, revision: currentSequence };
  for (const userId of [buyerUserId, sellerUserId]) await notify(tx, "LOI_EXPIRED", userId, facts);
}
