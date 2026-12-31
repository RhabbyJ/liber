import type { Prisma } from "@liber/db";
import { calculateLoi, LOI_RESPONSE_HOURS, type LoiRole, type LoiTerms } from "@liber/validators";
import { changesOf, problemsOf, proposalOf } from "../../components/loi/proposal";
import { isAgreed } from "../../components/loi/types";
import { endTime } from "../../lib/format";
import { inTransaction, type Tx } from "../core/db";
import { AppError, invalid } from "../core/errors";
import { addSystemLine } from "../deals/deals";
import { notify } from "../notify/notify";
import { doneBefore, expireLetter, lockThread, namesFor, notNow, orSay, requireGoing, requireSeen, type Seen } from "./change";
import { continued, draftSelect } from "./draft";
import { requirePreApproval } from "./evidence";
import { isCounter, refOf, type Thread } from "./thread";

type Sent = { letterId: string; to: string; until: Date };
/** Where a version goes: the letter, and the version it answers there. */
type Place = { id: string; parentId: string | null; sequence: number };

/**
 * Sends exactly the draft that was saved as `version`: the first letter, a counter, a correction of one's own unanswered
 * version, or the next letter after the last one ended. The buyer can always begin again, the seller only when the time
 * ran out. Without a `version` it is the last one once more, after nobody answered it in time. The same press twice sends once.
 */
export function sendLetter(userId: string, { version, ...seen }: Seen & { version: number | null }): Promise<Sent> {
  return inTransaction(async (tx) => {
    const locked = await lockThread(tx, userId, seen.letterId);
    const { deal, state, thread } = locked;
    const { letter, role, versions } = thread;
    const newest = versions.at(-1);
    const { about, other: to } = await namesFor(tx, letter, role);
    const earlier = await doneBefore(tx, letter, { actionId: seen.actionId, by: userId, types: ["COUNTER_SUBMITTED", "INITIAL_SUBMITTED"] });
    if (earlier) return { letterId: earlier, to, until: versions.filter(({ letterId }) => letterId === earlier).at(-1)!.deadline };

    const before = newest?.terms ?? null;
    const counter = role === "SELLER" || state === "mine" || (state === "theirs" && isCounter(versions, newest!));
    const terms = await orSay(`Your ${counter ? "counter" : "LOI"} was not submitted.`, async () => {
      requireSeen(thread, seen, to);
      const isOver = state === "declined" || state === "fell" || state === "stopped" || state === "withdrawn";
      if (isAgreed(state) || (version === null ? state !== "expired" : role === "SELLER" && isOver)) throw notNow(locked, to);
      requireGoing(deal, to);
      const wanted = await termsToSend(tx, userId, { before, thread, version });
      if (before && (state === "mine" || state === "theirs") && !changesOf(before, wanted).length) {
        throw invalid(state === "mine" ? "Nothing is different yet. Change a line, or agree to the terms." : "Nothing is different yet. Change the line you want to correct.");
      }
      return wanted;
    });

    let place: Place = { id: letter.id, parentId: letter.currentRevisionId, sequence: letter.currentSequence + 1 };
    if (state === "expired" && !letter.closedAt) await expireLetter(tx, letter, { quietly: true });
    if (state === "theirs") await takeBack(tx, thread, userId);
    if (state !== "mine" && state !== "unsent") place = await nextLetter(tx, thread);
    const until = await submit(tx, { ...place, actionId: seen.actionId, role, terms, userId });

    // What another device saved since this one was read has a higher number. It stays, as a change to what goes out now.
    if (version !== null) await tx.loiDraft.deleteMany({ where: { draftVersion: { lte: version }, negotiation: { conversationId: letter.conversationId }, ownerUserId: userId } });
    const kind = state === "theirs" ? "corrected" : state === "expired" && !changesOf(before!, terms).length ? "again" : counter ? "counter" : "letter";
    const event = kind === "corrected" ? "LOI_CORRECTED" : counter ? "LOI_COUNTERED" : "LOI_SUBMITTED";
    await addSystemLine(tx, letter.conversationId, event, userId, refOf(place.id, versions.length + 1));
    await notify(tx, "LOI_RECEIVED", deal.otherId, { ...about, answerBy: endTime(until), counter, exchangeId: thread.letters[0]!.id, kind, negotiationId: place.id, revision: place.sequence });
    return { letterId: place.id, to, until };
  });
}

/** The terms as the server lets them stand: only this side's lines count, and everything a letter needs is there. */
async function termsToSend(tx: Tx, userId: string, { before, thread, version }: { before: LoiTerms | null; thread: Thread; version: number | null }) {
  const { role } = thread;
  const terms = proposalOf(before, version === null ? before! : await writtenIn(tx, userId, thread, version), role);
  const lines = Object.entries(problemsOf(before, terms, role)).map(([key, fields]) => [key, Object.values(fields)[0]!] as const);
  const [first, ...others] = lines;
  if (first) throw invalid(others.length ? `${lines.length} lines need another look. ${first[1]}` : first[1], Object.fromEntries(lines));
  if (role === "BUYER") await requirePreApproval(tx, userId, terms);
  return terms;
}

/** What its writer had in front of them. A draft for an earlier version stands on the newest one, as on their page. */
async function writtenIn(tx: Tx, userId: string, thread: Thread, version: number) {
  const draft = await tx.loiDraft.findUnique({ select: draftSelect, where: { negotiationId_ownerUserId: { negotiationId: thread.letter.id, ownerUserId: userId } } });
  if (draft?.draftVersion !== version) throw new AppError("DRAFT_GONE", "You changed it in another tab or on another device. Check the newest changes, then submit.", { status: 409 });
  return continued(thread, draft).terms;
}

/** An unanswered version makes room for its correction. The other person hears of the correction, not of this. */
async function takeBack(tx: Tx, { letter, role }: Thread, userId: string) {
  await tx.loiNegotiation.update({ data: { closedAt: new Date(), closedReason: "WITHDRAWN", status: "WITHDRAWN" }, select: { id: true }, where: { id: letter.id } });
  await tx.loiEvent.create({
    data: {
      actorRole: role, actorUserId: userId, clientActionId: crypto.randomUUID(), metadata: { corrected: true }, negotiationId: letter.id,
      revisionId: letter.currentRevisionId, type: "WITHDRAWN",
    },
    select: { id: true },
  });
}

/**
 * The next letter of the exchange. The first version of a letter is always the buyer's, so when a seller goes on, it
 * opens with the buyer's last version, word for word and at its old time, and the seller's becomes the answer to it.
 */
async function nextLetter(tx: Tx, { letter, role, versions }: Thread): Promise<Place> {
  const { _max: { attempt } } = await tx.loiNegotiation.aggregate({ _max: { attempt: true }, where: { conversationId: letter.conversationId } });
  const [{ snapshot }] = await tx.$queryRaw<{ snapshot: Prisma.JsonObject }[]>`SELECT app_private.home_snapshot(${letter.propertyId}) AS snapshot`;
  const { buyerUserId, conversationId, inviteId, propertyId, propertyIdentityVersion, sellerUserId } = letter;
  const { id } = await tx.loiNegotiation.create({
    data: { attempt: attempt! + 1, buyerUserId, conversationId, inviteId, propertyId, propertyIdentityVersion, propertySnapshot: snapshot, sellerUserId }, select: { id: true },
  });
  if (role === "BUYER") return { id, parentId: null, sequence: 1 };
  const theirs = versions.filter(({ author }) => author === "BUYER").at(-1)!;
  const [copy] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO public."LoiRevision" ("negotiationId", sequence, kind, "submittedByUserId", "submittedByRole", "schemaVersion", "calculationVersion", terms, "computedSummary", "responseDeadline", "submittedAt")
    SELECT ${id}::uuid, 1, 'INITIAL', "submittedByUserId", "submittedByRole", "schemaVersion", "calculationVersion", terms, "computedSummary", "responseDeadline", "submittedAt"
    FROM public."LoiRevision" WHERE id = ${theirs.id}::uuid RETURNING id::text`;
  return { id, parentId: copy.id, sequence: 2 };
}

/** Returns until when the other person can answer. */
async function submit(tx: Tx, { actionId, id, parentId, role, sequence, terms, userId }: Place & { actionId: string; role: LoiRole; terms: LoiTerms; userId: string }) {
  const money = calculateLoi(terms)!;
  const now = new Date();
  const until = new Date(now.getTime() + LOI_RESPONSE_HOURS * 3_600_000);
  const revision = await tx.loiRevision.create({
    data: {
      calculationVersion: money.calculationVersion, computedSummary: money, kind: sequence === 1 ? "INITIAL" : "COUNTER", negotiationId: id, parentRevisionId: parentId,
      responseDeadline: until, schemaVersion: terms.schemaVersion, sequence, submittedAt: now, submittedByRole: role,
      submittedByUserId: userId, terms,
    },
    select: { id: true },
  });
  await tx.loiNegotiation.update({
    data: { currentRevisionId: revision.id, currentSequence: sequence, status: role === "BUYER" ? "AWAITING_SELLER_RESPONSE" : "AWAITING_BUYER_RESPONSE" },
    select: { id: true }, where: { id },
  });
  await tx.loiEvent.create({
    data: { actorRole: role, actorUserId: userId, clientActionId: actionId, negotiationId: id, revisionId: revision.id, type: sequence === 1 ? "INITIAL_SUBMITTED" : "COUNTER_SUBMITTED" },
    select: { id: true },
  });
  return until;
}
