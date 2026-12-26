import { prisma, Prisma } from "@liber/db";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { inTransaction, type Tx } from "../core/db";
import { AppError } from "../core/errors";
import { endDeals, lockMyDeal } from "../deals/deals";
import { leaveSearch, write as writeMessage } from "../test/database";
import { endLetter } from "./answer";
import { saveDraft } from "./draft";
import { jobs } from "./jobs";
import { lettersIn, linesIn, openDeal, pass, READY, seen, submit, write, type TestDeal } from "./letters.test-helper";
import { readExchange } from "./read";
import { sendLetter } from "./send";
import { startLetter } from "./start";
import { threadOf } from "./thread";

/** What happens while a letter goes out, once its draft has been read. */
const sending = vi.hoisted(() => ({ meanwhile: null as (() => Promise<unknown>) | null }));
vi.mock("./evidence", async (load) => {
  const real = await load<typeof import("./evidence")>();
  return {
    ...real,
    requirePreApproval: async (...given: Parameters<typeof real.requirePreApproval>) => {
      const { meanwhile: run } = sending;
      sending.meanwhile = null;
      await run?.();
      return real.requirePreApproval(...given);
    },
  };
});

// Two people at the same moment need two real connections, so these tests make real rows, which go when all are over.
const db = prisma as unknown as Tx;
const deals: TestDeal[] = [];
async function realDeal() {
  const deal = await prisma.$transaction((tx) => openDeal(tx));
  deals.push(deal);
  return deal;
}
afterAll(async () => {
  await leaveSearch(deals.map(({ buyerId }) => buyerId));
  for (const deal of deals) await forget(deal);
}, 60_000);

/** A letter that waits for the seller, seen by everybody. Several rounds, because every race can go either way. */
async function meanwhile(test: (deal: TestDeal & { letterId: string }) => Promise<void>, rounds = 4) {
  for (let round = 0; round < rounds; round += 1) {
    const deal = await realDeal();
    const letterId = await startLetter(deal.buyerId, deal.conversationId);
    await submit(db, deal.buyerId, letterId);
    await test({ ...deal, letterId });
  }
}

async function forget({ buyerId, conversationId, inviteId, profileId, propertyId, sellerId }: TestDeal) {
  const people = Prisma.sql`(${buyerId}::uuid, ${sellerId}::uuid)`;
  const letters = Prisma.sql`(SELECT id FROM public."LoiNegotiation" WHERE "conversationId" = ${conversationId}::uuid)`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
    for (const rows of [
      Prisma.sql`"LoiEvent" WHERE "negotiationId" IN ${letters}`, Prisma.sql`"LoiDraft" WHERE "negotiationId" IN ${letters}`, Prisma.sql`"LoiRevision" WHERE "negotiationId" IN ${letters}`,
      Prisma.sql`"LoiNegotiation" WHERE "conversationId" = ${conversationId}::uuid`, Prisma.sql`"Message" WHERE "conversationId" = ${conversationId}::uuid`,
      Prisma.sql`"ConversationParticipant" WHERE "conversationId" = ${conversationId}::uuid`, Prisma.sql`"Conversation" WHERE id = ${conversationId}::uuid`, Prisma.sql`"Invite" WHERE id = ${inviteId}`,
      Prisma.sql`"SellerProperty" WHERE id = ${propertyId}`, Prisma.sql`buyer_desired_service_areas WHERE buyer_profile_id = ${profileId}`, Prisma.sql`"BuyerProfile" WHERE id = ${profileId}`,
      Prisma.sql`"SellerAccess" WHERE "userId" IN ${people}`, Prisma.sql`"Notification" WHERE "userId" IN ${people}`, Prisma.sql`"EmailOutbox" WHERE "userId" IN ${people}`,
      Prisma.sql`"User" WHERE id IN ${people}`,
    ]) await tx.$executeRaw`DELETE FROM public.${rows}`;
    await tx.$executeRaw`DELETE FROM auth.users WHERE id IN ${people}`;
  });
}

/** What came of two attempts at the same moment: the refusals must be words for a person, never a fault. */
async function together(...attempts: (() => Promise<unknown>)[]) {
  const outcomes = await Promise.allSettled(attempts.map((attempt) => attempt()));
  return outcomes.map((outcome) => {
    if (outcome.status === "fulfilled") return "done";
    expect(outcome.reason).toBeInstanceOf(AppError);
    return (outcome.reason as AppError).code;
  });
}
const counts = async (letterId: string) => Object.fromEntries((await prisma.loiEvent.groupBy({ _count: true, by: ["type"], where: { negotiationId: letterId } })).map(({ _count, type }) => [type, _count]));

describe("at the same moment", () => {
  it("what another device saves while the letter goes out is kept as a change to it", async () => {
    const { buyerId, conversationId } = await realDeal();
    const letterId = await startLetter(buyerId, conversationId);
    const version = await write(db, buyerId, letterId, READY);
    sending.meanwhile = () => saveDraft(buyerId, letterId, { sequence: 0, terms: { ...READY, closingDays: 45 }, version });
    await sendLetter(buyerId, { actionId: randomUUID(), letterId, sequence: 0, version });
    const { shown, writing } = await readExchange(buyerId, letterId);
    expect([shown!.glance, writing!.terms.closingDays, writing!.changes]).toEqual([expect.anything(), 45, 1]);
  });

  it("one letter is begun for two presses", async () => {
    const deal = await realDeal();
    const ids = await Promise.all([1, 2, 3].map(() => startLetter(deal.buyerId, deal.conversationId)));
    expect(new Set(ids).size).toBe(1);
    expect(await lettersIn(db, deal.conversationId)).toHaveLength(1);
  });

  it("the same press counts once, and two devices make one counter", () => meanwhile(async ({ conversationId, letterId, sellerId }) => {
    const version = await write(db, sellerId, letterId, { ...READY, closingDays: 45 });
    const press = { letterId, sequence: 1, version };
    const same = randomUUID();
    const [first, second, other] = await together(...[same, same, randomUUID()].map((actionId) => () => sendLetter(sellerId, { ...press, actionId })));
    expect([[first, second], other]).toEqual(other === "done" ? [["CONFLICT", "CONFLICT"], "done"] : [["done", "done"], "CONFLICT"]);
    expect(await counts(letterId)).toEqual({ COUNTER_SUBMITTED: 1, INITIAL_SUBMITTED: 1 });
    expect(await linesIn(db, conversationId)).toEqual(["LOI_SUBMITTED", "LOI_COUNTERED"]);
  }));

  it("either the seller agrees or the buyer corrects", () => meanwhile(async ({ buyerId, conversationId, letterId, sellerId }) => {
    const version = await write(db, buyerId, letterId, { ...READY, closingDays: 45 });
    const press = await seen(db, letterId);
    const outcome = await together(() => endLetter(sellerId, "agree", press), () => sendLetter(buyerId, { actionId: randomUUID(), letterId, sequence: 1, version }));
    expect([...outcome].sort()).toEqual(["CONFLICT", "done"]);
    const letters = await lettersIn(db, conversationId);
    if (outcome[0] === "done") expect(letters).toMatchObject([{ status: "TERMS_ALIGNED" }]);
    else expect(letters).toMatchObject([{ status: "WITHDRAWN" }, { currentSequence: 1, status: "AWAITING_SELLER_RESPONSE" }]);
  }));

  it("either the terms are agreed first or the conversation ends first", () => meanwhile(async ({ buyerId, conversationId, inviteId, letterId, sellerId }) => {
    const press = await seen(db, letterId);
    const [agreed, ended] = await together(() => endLetter(sellerId, "agree", press), () => inTransaction(async (tx) => {
      await lockMyDeal(tx, buyerId, { inviteId });
      await endDeals(tx, { actorId: buyerId, inviteIds: [inviteId], reason: "CLOSED_BY_BUYER" });
    }));
    expect(ended).toBe("done");
    expect(["done", "DEAL_CLOSED"]).toContain(agreed);
    expect(await lettersIn(db, conversationId)).toMatchObject([{ status: agreed === "done" ? "TERMS_ALIGNED" : "READ_ONLY" }]);
  }));

  it("a message never makes a letter fail, nor the other way round", () => meanwhile(async ({ buyerId, conversationId, letterId, sellerId }) => {
    const version = await write(db, sellerId, letterId, { ...READY, closingDays: 45 });
    const say = (userId: string) => () => inTransaction((tx) => writeMessage(tx, conversationId, userId));
    expect(await together(
      say(buyerId), say(sellerId), () => sendLetter(sellerId, { actionId: randomUUID(), letterId, sequence: 1, version }), say(buyerId), say(sellerId),
    )).toEqual(Array(5).fill("done"));
    expect((await threadOf(prisma, buyerId, { letterId })).versions).toHaveLength(2);
  }));

  it("the clean-up and an answer to an expired letter close it once", () => meanwhile(async ({ conversationId, letterId, sellerId }) => {
    const version = await write(db, sellerId, letterId, { ...READY, closingDays: 45 });
    await prisma.$transaction((tx) => pass(tx, letterId));
    const [answered] = await together(
      () => sendLetter(sellerId, { actionId: randomUUID(), letterId, sequence: 1, version }), () => jobs[0]!.run({ deadline: Date.now() + 5_000, now: new Date() }),
    );
    expect(answered).toBe("done");
    expect(await counts(letterId)).toEqual({ EXPIRED: 1, INITIAL_SUBMITTED: 1 });
    expect(await lettersIn(db, conversationId)).toMatchObject([{ status: "EXPIRED" }, { currentSequence: 2, status: "AWAITING_BUYER_RESPONSE" }]);
  }));
});
