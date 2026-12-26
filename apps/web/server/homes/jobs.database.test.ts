import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, endDeals, lockMyDeal } from "../deals/deals";
import { openDeal } from "../messaging/routes.test-helper";
import { buyer, invite, undone, waitingDeal } from "../test/database";
import { jobs } from "./jobs";

/** Whatever else has changed on this computer is told as well, so the tests look at their own people only. */
const run = () => jobs[0]!.run({ deadline: Date.now() + 10_000, now: new Date() });

/** The seller saved another price this long ago, when everybody had their invite already. */
async function cost(tx: Tx, propertyId: string, price: number | null, { minutesAgo = 11 } = {}) {
  await tx.conversation.updateMany({ data: { createdAt: new Date(Date.now() - 3_600_000) }, where: { invite: { propertyId } } });
  await tx.sellerProperty.update({ data: { price, updatedAt: new Date(Date.now() - minutesAgo * 60_000) }, where: { id: propertyId } });
}
const linesOf = async (tx: Tx, conversationId: string) => (await tx.message.findMany({
  orderBy: { seq: "asc" }, select: { actorUserId: true, refId: true }, where: { conversationId, event: "PRICE_CHANGED" },
}));
const told = async (tx: Tx, userId: string) => (await tx.notification.findMany({
  orderBy: { createdAt: "asc" }, select: { body: true, href: true, title: true }, where: { type: "PRICE_CHANGED", userId },
}));

describe("a new price", () => {
  it("is told once, in the conversation and in the bell, to everybody who is still in it", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    const other = await buyer(tx, "Omar Ruiz");
    const open = { ...other, ...await invite(tx, { profileId: other.profileId, propertyId: deal.propertyId, sellerId: deal.sellerId }) };
    await acceptDeal(tx, await lockMyDeal(tx, other.userId, open));
    const gone = await buyer(tx, "Sven Stone");
    const ended = await invite(tx, { profileId: gone.profileId, propertyId: deal.propertyId, sellerId: deal.sellerId });
    await endDeals(tx, { actorId: gone.userId, inviteIds: [ended.inviteId], reason: "DECLINED" });

    await cost(tx, deal.propertyId, 1_050_000);
    await run();
    await run();
    for (const { conversationId } of [deal, open]) expect(await linesOf(tx, conversationId)).toEqual([{ actorUserId: deal.sellerId, refId: "1050000" }]);
    expect(await linesOf(tx, ended.conversationId)).toEqual([]);
    const { addressLine1 } = await tx.sellerProperty.findUniqueOrThrow({ where: { id: deal.propertyId } });
    const news = { body: "$1,050,000, down from $1,100,000", title: `New price for ${addressLine1}` };
    expect(await told(tx, deal.buyerId)).toEqual([{ ...news, href: `/buyer/invites/${deal.inviteId}` }]);
    expect(await told(tx, other.userId)).toEqual([{ ...news, href: `/messages/${open.conversationId}` }]);
    expect(await told(tx, deal.sellerId)).toEqual([]);

  }));

  it("is told again when it comes back to one they have heard of, and the latest one stands in the bell", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, propertyId } = await waitingDeal(tx);
    for (const price of [1_050_000, 1_000_000, 1_050_000]) {
      await cost(tx, propertyId, price);
      await run();
      expect((await told(tx, buyerId)).map(({ body }) => body)).toEqual([expect.stringContaining(price === 1_000_000 ? "$1,000,000, down from" : "$1,050,000,")]);
    }
    expect((await linesOf(tx, conversationId)).map(({ refId }) => refId)).toEqual(["1050000", "1000000", "1050000"]);
    const mails = await tx.emailOutbox.findMany({ orderBy: { createdAt: "asc" }, select: { subjectId: true }, where: { kind: "PRICE_CHANGED", userId: buyerId } });
    expect(mails.map(({ subjectId }) => subjectId)).toEqual([2, 3, 4].map((line) => `${inviteId}:${line}`));
  }));

  it("is told in the seller's name and still leaves unread what waits for them", () => undone(async (tx) => {
    const { buying, conversationId, propertyId, selling } = await openDeal(tx);
    const unread = async () => (await selling.list()).json.rows[0]!.unread;
    await buying.say(conversationId, "Is the roof new? I could come tomorrow at 9.");
    expect(await unread()).toBeGreaterThan(0);
    const before = await unread();
    await cost(tx, propertyId, 1_050_000);
    await run();
    expect(await linesOf(tx, conversationId)).toHaveLength(1);
    expect(await unread()).toBe(before);
  }));

  it("that was only mistyped is never told", () => undone(async (tx) => {
    const { conversationId, propertyId } = await waitingDeal(tx);
    await cost(tx, propertyId, 105_000, { minutesAgo: 9 });
    await run();
    await cost(tx, propertyId, 1_100_000);
    await run();
    expect(await linesOf(tx, conversationId)).toEqual([]);
  }));

  it("is also told when there was none before, and not when it is taken away", () => undone(async (tx) => {
    // Until 2026-12 a home without a price had 0.
    for (const none of [null, 0]) {
      const { buyerId, conversationId, propertyId } = await waitingDeal(tx, { price: none });
      await run();
      await cost(tx, propertyId, 990_000);
      await run();
      expect((await told(tx, buyerId)).map(({ body }) => body)).toEqual(["$990,000"]);
      await cost(tx, propertyId, null);
      await run();
      expect(await linesOf(tx, conversationId)).toHaveLength(1);
    }
  }));

  it("waits while the deal is on hold, and stays in the chat for somebody who muted it", () => undone(async (tx) => {
    const { buyerId, conversationId, propertyId, sellerId } = await waitingDeal(tx);
    await cost(tx, propertyId, 1_050_000);
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: sellerId } });
    await run();
    expect(await linesOf(tx, conversationId)).toEqual([]);
    await tx.sellerAccess.update({ data: { status: "APPROVED" }, where: { userId: sellerId } });
    await tx.conversationParticipant.updateMany({ data: { mutedAt: new Date() }, where: { conversationId, userId: buyerId } });
    await run();
    expect([await linesOf(tx, conversationId), await told(tx, buyerId)]).toEqual([[{ actorUserId: sellerId, refId: "1050000" }], []]);
  }));
});
