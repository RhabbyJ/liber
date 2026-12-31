import type { Prisma } from "@liber/db";
import { firstTerms, LOI_RESPONSE_HOURS, type LoiOwnCosts, type LoiRole, type LoiTerms } from "@liber/validators";
import { OLD_LETTERS } from "@liber/validators/src/loi-old-letters.fixture";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { PUT } from "../../app/api/loi/negotiations/[negotiationId]/draft/route";
import type { Tx } from "../core/db";
import { acceptDeal, lockMyDeal } from "../deals/deals";
import { as, buyer, home, invite, seller, waitingDeal } from "../test/database";
import { saveDraft } from "./draft";
import { sendLetter } from "./send";
import { startLetter } from "./start";
import { threadOf } from "./thread";

// For the tests of letters: a deal the buyer has replied to, terms that can be submitted, and the usual moves.

export async function openDeal(tx: Tx) {
  const deal = await waitingDeal(tx);
  await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
  return deal;
}
export type TestDeal = Awaited<ReturnType<typeof openDeal>>;

/** Everything a buyer has to say, paid in cash, for a home of $1.1M outside the City of Los Angeles. */
export const READY: LoiTerms = {
  ...firstTerms({ downPayment: null, financing: "CASH", hoaMonthly: null, price: 1_100_000 }),
  buyerContact: { company: "", email: "maya@example.com", name: "Maya Rivera", phone: "310 555 0100" }, buyerName: "Maya Rivera", city: "NO",
};

/** Saves these changes on top of what the person has in front of them, and submits them. */
export async function submit(tx: Tx, userId: string, letterId: string, change: Partial<LoiTerms> = {}, actionId = randomUUID()) {
  const { letter, versions } = await threadOf(tx, userId, { letterId });
  const version = await write(tx, userId, letter.id, { ...(versions.at(-1)?.terms ?? READY), ...change });
  return sendLetter(userId, { actionId, letterId: letter.id, sequence: letter.currentSequence, version });
}

/** Saves a draft as the browser does, and returns its version. */
export async function write(tx: Tx, userId: string, letterId: string, terms: LoiTerms) {
  const { currentSequence: sequence } = await tx.loiNegotiation.findUniqueOrThrow({ select: { currentSequence: true }, where: { id: letterId } });
  const draft = await tx.loiDraft.findUnique({ select: { draftVersion: true }, where: { negotiationId_ownerUserId: { negotiationId: letterId, ownerUserId: userId } } });
  const saved = await saveDraft(userId, letterId, { sequence, terms, version: draft?.draftVersion ?? 0 });
  if ("newer" in saved) throw new Error("This draft should have been saved.");
  return saved.version;
}

/** The request with which the browser saves a draft. */
export function putDraft(userId: string, letterId: string, body: string) {
  const request = new NextRequest(`http://localhost:3004/api/loi/negotiations/${letterId}/draft`, {
    body, headers: { "Content-Type": "application/json", host: "localhost:3004", origin: "http://localhost:3004", "sec-fetch-site": "same-origin" }, method: "PUT",
  });
  return as(userId, () => PUT(request, { params: Promise.resolve({ negotiationId: letterId }) }));
}

/** A letter the buyer has submitted and the seller can answer. */
export async function sentLetter(tx: Tx, change: Partial<LoiTerms> = {}) {
  const deal = await openDeal(tx);
  const letterId = await startLetter(deal.buyerId, deal.conversationId);
  await submit(tx, deal.buyerId, letterId, change);
  return { ...deal, letterId };
}

/** Another buyer's letter for the same home. */
export async function rival(tx: Tx, { propertyId, sellerId }: Pick<TestDeal, "propertyId" | "sellerId">, name: string, change: Partial<LoiTerms> = {}) {
  const { profileId, userId } = await buyer(tx, name);
  const letter = await nextDeal(tx, { buyerId: userId, profileId, propertyId, sellerId });
  await submit(tx, userId, letter.letterId, { ...READY, ...change });
  return { ...letter, buyerId: userId };
}

/** The same buyer begins a letter about somebody else's home. */
export async function otherHome(tx: Tx, { buyerId, profileId }: Pick<TestDeal, "buyerId" | "profileId">) {
  const sellerId = await seller(tx, "Omar Haddad");
  return { ...await nextDeal(tx, { buyerId, profileId, propertyId: await home(tx, sellerId), sellerId }), sellerId };
}

async function nextDeal(tx: Tx, { buyerId, ...deal }: Pick<TestDeal, "buyerId" | "profileId" | "propertyId" | "sellerId">) {
  const { conversationId } = await invite(tx, deal);
  await acceptDeal(tx, await lockMyDeal(tx, buyerId, { conversationId }));
  return { conversationId, letterId: await startLetter(buyerId, conversationId) };
}

type OldLetter = { own: Record<LoiRole, LoiOwnCosts | null>; summary: Prisma.InputJsonObject; terms: Prisma.InputJsonObject };

/** A stored letter as an older release wrote it, by the version of its calculation, once the migration has moved what each side had noted in it. */
export async function oldLetter(tx: Tx, calculationVersion: keyof typeof OLD_LETTERS, { own, summary, terms }: OldLetter = OLD_LETTERS[calculationVersion]) {
  const deal = await openDeal(tx);
  const letterId = await startLetter(deal.buyerId, deal.conversationId);
  const now = new Date();
  const { id } = await tx.loiRevision.create({
    data: {
      calculationVersion, computedSummary: summary, kind: "INITIAL", negotiationId: letterId, responseDeadline: new Date(now.getTime() + LOI_RESPONSE_HOURS * 3_600_000), schemaVersion: 1,
      sequence: 1, submittedAt: now, submittedByRole: "BUYER", submittedByUserId: deal.buyerId, terms,
    },
    select: { id: true },
  });
  await tx.loiNegotiation.update({ data: { currentRevisionId: id, currentSequence: 1, status: "AWAITING_SELLER_RESPONSE" }, where: { id: letterId } });
  await tx.loiEvent.create({ data: { actorRole: "BUYER", actorUserId: deal.buyerId, clientActionId: randomUUID(), negotiationId: letterId, revisionId: id, type: "INITIAL_SUBMITTED" } });
  const noted = [{ costs: own.BUYER, userId: deal.buyerId }, { costs: own.SELLER, userId: deal.sellerId }];
  await tx.loiOwnCosts.createMany({ data: noted.flatMap(({ costs, userId }) => (costs ? [{ costs, propertyId: deal.propertyId, userId }] : [])) });
  return { ...deal, letterId };
}

/** The same old letter, had this side noted $76,543.21 of other costs for itself, and the seller $12,345.67 for their agent. It stands in the terms and in that side's sums. */
export function notedOtherwise(calculationVersion: 3 | 5 | 7, role: LoiRole): OldLetter {
  const { own, summary, terms } = structuredClone(OLD_LETTERS[calculationVersion]);
  const [estimates, sums] = [terms.costsAndCredits.closingCostEstimates as Record<string, unknown>, summary as Record<string, unknown>];
  const [cash, costs, other] = role === "BUYER"
    ? ["buyerCashDueAtClosingCents", "buyerClosingCostsCents", "buyerOtherClosingCostsCents"] : ["sellerCashBeforePayoffsCents", "sellerClosingCostsCents", "sellerOtherClosingCostsCents"];
  let more = 7_654_321 - Number(sums[other] ?? estimates[other] ?? 0);
  estimates[other] = 7_654_321;
  if (other in sums) sums[other] = 7_654_321;
  if (role === "SELLER") {
    more += 1_234_567 - summary.sellerAgentCommissionCents;
    estimates.sellerAgentCommissionAmount = "$12,345.67";
    summary.sellerAgentCommissionCents = 1_234_567;
  }
  sums[costs] = Number(sums[costs]) + more;
  sums[cash] = Number(sums[cash]) + (role === "BUYER" ? more : -more);
  return { own: { ...own, [role]: { agent: role === "SELLER" ? { cents: 1_234_567 } : null, other: 7_654_321 } }, summary, terms };
}

/** What the person has seen, for agreeing, declining and withdrawing. */
export async function seen(tx: Tx, letterId: string) {
  const { currentSequence } = await tx.loiNegotiation.findUniqueOrThrow({ select: { currentSequence: true }, where: { id: letterId } });
  return { actionId: randomUUID(), letterId, sequence: currentSequence };
}

/** Lets hours pass for a letter and the ones before it. Versions cannot be changed, so the rules are switched off for this one step. */
export async function pass(tx: Tx, letterId: string, hours = LOI_RESPONSE_HOURS + 1) {
  await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
  await tx.$executeRaw`
    UPDATE public."LoiRevision" SET "submittedAt" = "submittedAt" - make_interval(mins => ${Math.round(hours * 60)}::integer), "responseDeadline" = "responseDeadline" - make_interval(mins => ${Math.round(hours * 60)}::integer)
    WHERE "negotiationId" IN (
      SELECT every.id FROM public."LoiNegotiation" every JOIN public."LoiNegotiation" one ON one."conversationId" = every."conversationId" WHERE one.id = ${letterId}::uuid)`;
  await tx.$executeRaw`SET LOCAL session_replication_role = origin`;
}

/** Moves the days on which something became of the terms. Over is over, so the rules are switched off for this one step. */
export async function ago(tx: Tx, letterId: string, days: { closedAt?: number; contractAt?: number }) {
  const data = Object.fromEntries(Object.entries(days).map(([name, many]) => [name, new Date(Date.now() - many * 86_400_000)]));
  await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
  await tx.loiNegotiation.update({ data, select: { id: true }, where: { id: letterId } });
  await tx.$executeRaw`SET LOCAL session_replication_role = origin`;
}

export const lettersIn = (tx: Tx, conversationId: string) => tx.loiNegotiation.findMany({
  orderBy: { attempt: "asc" }, select: { attempt: true, closedReason: true, currentSequence: true, id: true, status: true }, where: { conversationId },
});
export const linesIn = async (tx: Tx, conversationId: string) => (await tx.message.findMany({
  orderBy: { seq: "asc" }, select: { event: true }, where: { conversationId, event: { not: "INVITE_ACCEPTED" }, kind: "SYSTEM" },
})).map(({ event }) => event);
/** What somebody heard about letters, without the home: it has another address every time. */
export const noticesOf = async (tx: Tx, userId: string) => (await tx.notification.findMany({
  orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { title: true }, where: { type: { startsWith: "LOI" }, userId },
})).map(({ title }) => title.replace(/ for \d+ Test Grove Ave/, ""));
