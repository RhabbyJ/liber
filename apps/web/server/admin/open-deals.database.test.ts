import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, endDeals, findDeals, lockMyDeal } from "../deals/deals";
import { endLetter } from "../loi/answer";
import { seen, submit } from "../loi/letters.test-helper";
import { startLetter } from "../loi/start";
import { buyer, home, invite, refusal, seller, undone, waitingDeal } from "../test/database";
import { admin, logged, told } from "./fixtures.test-helper";
import { endDeal } from "./open-deals";
import { personPage } from "./person";

const deals = async (id: string, adminId: string) => (await personPage(id, adminId))!.deals;
const accept = async (tx: Tx, deal: { buyerId: string; inviteId: string }) => acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));

describe("what is going on between somebody and others", () => {
  it("is there for both of them, in the words everybody uses, until it is over", () => undone(async (tx) => {
    const [avery, sellerId, { profileId, userId: buyerId }] = [await admin(tx), await seller(tx), await buyer(tx)];
    const propertyId = await home(tx, sellerId, { addressLine1: "7 Elm Street", addressLine2: "Unit 4" });
    const deal = { buyerId, sellerId, ...await invite(tx, { profileId, propertyId, sellerId }) };
    expect(await deals(deal.sellerId, avery)).toMatchObject({
      list: [{ home: "7 Elm Street, Unit 4", id: deal.inviteId, other: { href: `/admin/people/${deal.buyerId}`, name: "Maya Rivera" }, toBuyer: true, what: "invite", words: { label: "Waiting for a reply", tone: "wait" } }],
      more: 0,
    });
    expect((await deals(deal.buyerId, avery)).list).toMatchObject([{ other: { name: "Nora Ellison" }, toBuyer: false }]);

    await accept(tx, deal);
    expect((await deals(deal.buyerId, avery)).list).toMatchObject([{ what: "chat", words: { label: "In contact", tone: "good" } }]);
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: deal.sellerId } });
    expect((await deals(deal.sellerId, avery)).list).toMatchObject([{ what: "chat", words: { label: "On hold", tone: "wait" } }]);
    await endDeals(tx, { actorId: deal.buyerId, inviteIds: [deal.inviteId], reason: "CLOSED_BY_BUYER" });
    expect(await deals(deal.sellerId, avery)).toEqual({ list: [], more: 0 });
  }));

  it("says how far they have come, and nothing of a letter that was not submitted", () => undone(async (tx) => {
    const avery = await admin(tx);
    const deal = await waitingDeal(tx);
    await accept(tx, deal);
    const step = async () => {
      const [mine, theirs] = [await deals(deal.sellerId, avery), await deals(deal.buyerId, avery)].map(({ list }) => list.map(({ words }) => words.label).join());
      expect(mine).toBe(theirs);
      return mine;
    };
    const tour = await tx.tour.create({
      data: { clientActionId: randomUUID(), conversationId: deal.conversationId, durationMinutes: 30, proposedByUserId: deal.sellerId, slots: [new Date(Date.now() + 86_400_000)], status: "PROPOSED" },
    });
    expect(await step()).toBe("Tour suggested");
    await tx.tour.update({ data: { decidedAt: new Date(), decidedByUserId: deal.buyerId, startsAt: tour.slots[0], status: "CONFIRMED" }, where: { id: tour.id } });
    expect(await step()).toMatch(/^Tour on \w{3},\s/);
    await tx.tour.update({ data: { startsAt: new Date(Date.now() - 86_400_000), status: "DONE" }, where: { id: tour.id } });
    const letterId = await startLetter(deal.buyerId, deal.conversationId);
    expect(await step()).toBe("Toured the home");
    await submit(tx, deal.buyerId, letterId);
    expect(await step()).toBe("Letter waits for the seller");
    await endLetter(deal.sellerId, "agree", await seen(tx, letterId));
    expect(await step()).toBe("Terms aligned");
    const says = (data: { contractAt?: Date; fellThroughAt?: Date | null; saleClosedAt?: Date }) => tx.loiNegotiation.update({ data: { ...data, outcomeByUserId: deal.sellerId }, where: { id: letterId } });
    await says({ contractAt: new Date() });
    expect(await step()).toBe("Under contract");
    await says({ fellThroughAt: new Date() });
    expect(await step()).toBe("Fell through");
    const at = new Date();
    await says({ fellThroughAt: null, saleClosedAt: at });
    expect(await step()).toBe("Sale closed");
    // The home is put away with the sale, which ends the chat. It stays here, and there is nothing left to end.
    await endDeals(tx, { actorId: deal.sellerId, inviteIds: [deal.inviteId], reason: "HOME_ARCHIVED" });
    expect((await deals(deal.buyerId, avery)).list).toMatchObject([{ bought: true, what: "chat", words: { label: "Sale closed", tone: "good" } }]);
  }));

  it("shows the newest twenty and counts the others", () => undone(async (tx) => {
    const [avery, sellerId, { profileId }] = [await admin(tx), await seller(tx), await buyer(tx)];
    for (let place = 0; place < 22; place += 1) {
      const { inviteId } = await invite(tx, { profileId, propertyId: await home(tx, sellerId, { addressLine1: `${place} Elm Street` }), sellerId });
      await tx.invite.update({ data: { sentAt: new Date(Date.now() - (30 - place) * 60_000) }, where: { id: inviteId } });
    }
    const { list, more } = await deals(sellerId, avery);
    expect([list.length, list[0]!.home, list.at(-1)!.home, more]).toEqual([20, "21 Elm Street", "2 Elm Street", 2]);
  }));
});

describe("ending one of them", () => {
  it("tells both that it is over and keeps the reason for admins", () => undone(async (tx) => {
    const [avery, deal] = [await admin(tx), await waitingDeal(tx)];
    await accept(tx, deal);
    const { home: address, what } = await endDeal(avery, { inviteId: deal.inviteId, note: "She wrote to us.", reason: "ASKED" });
    expect(what).toBe("chat");
    expect(await findDeals(tx, [deal.inviteId])).toMatchObject([{ endedById: avery, endReason: "ADMIN", phase: "ENDED" }]);
    for (const id of [deal.buyerId, deal.sellerId]) {
      expect((await told(tx, id)).find(({ type }) => type === "DEAL_ENDED")).toMatchObject({
        href: `/messages/${deal.conversationId}`, title: `The chat about ${address} has ended`,
      });
      expect(JSON.stringify(await told(tx, id))).not.toMatch(/asked us|She wrote|Avery/);
    }
    expect(await logged(tx, deal.inviteId)).toMatchObject([{ action: "deal.ended", actorUserId: avery, metadata: { address, reason: "One of the two asked us to end it. She wrote to us.", what: "chat" } }]);
  }));

  it("happens once, whoever was faster", () => undone(async (tx) => {
    const [avery, alex, one, expired] = [await admin(tx), await admin(tx, "Alex Kim"), await waitingDeal(tx), await waitingDeal(tx, { hours: 1 })];
    for (let times = 0; times < 2; times += 1) expect(await endDeal(avery, { inviteId: one.inviteId, reason: "MISTAKE" })).toMatchObject({ what: "invite" });
    expect(await refusal(tx, () => endDeal(alex, { inviteId: one.inviteId, reason: "MISTAKE" }))).toMatchObject({ code: "CONFLICT", message: "Avery already ended this." });
    expect(await logged(tx, one.inviteId)).toHaveLength(1);
    // Over by itself, although the clock has not written it down yet.
    await tx.$executeRaw`UPDATE public."Invite" SET "sentAt" = "sentAt" - interval '3 days', "expiresAt" = "expiresAt" - interval '3 days' WHERE id = ${expired.inviteId}`;
    expect(await refusal(tx, () => endDeal(avery, { inviteId: expired.inviteId, reason: "MISTAKE" }))).toMatchObject({ message: "This has ended already." });
    expect(await refusal(tx, () => endDeal(avery, { inviteId: "nothing", reason: "MISTAKE" }))).toMatchObject({ code: "NOT_FOUND" });
  }));
});
