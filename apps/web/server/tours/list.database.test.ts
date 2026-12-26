import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { fromPacificClock } from "../../lib/tour-times";
import { block } from "../blocks/actions";
import type { Tx } from "../core/db";
import { endDeals } from "../deals/deals";
import { endConversation } from "../messaging/actions";
import { browserOf, inDays, openDeal } from "../messaging/routes.test-helper";
import { as, buyer, form, home, invite, person, seller, undone } from "../test/database";
import { myTours } from "./list";

const ten = inDays(3, "10:00");
const startsAt = fromPacificClock(ten)!.toISOString();
const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000);

/** Two people who agreed on a tour: the seller suggested it, the buyer said yes. */
async function agreed(tx: Tx) {
  const deal = await openDeal(tx);
  const { json: { id: tourId } } = await deal.selling.propose(deal.conversationId, [ten]);
  await deal.buying.answer(deal.conversationId, tourId, { answer: "confirm", at: startsAt });
  return { ...deal, tourId };
}

/** What stands on somebody's page: the tour, and how its conversation stands. */
const pageOf = async (userId: string, past?: number) =>
  (await myTours(userId, past)).tours.map(({ chat: { state }, tour: { by, status } }) => [status, by, state.kind === "ended" ? state.reason : state.kind].join(" "));

describe("the page with somebody's tours", () => {
  it("shows both people the same tours, each from their side, and nobody else", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, profileId, sellerId } = await agreed(tx);
    await buying.propose(conversationId, [inDays(4, "10:00")]);
    const other = await openDeal(tx);
    await other.selling.propose(other.conversationId, [ten]);
    expect((await pageOf(buyerId)).sort()).toEqual(["CONFIRMED them open", "PROPOSED me open"]);
    expect((await pageOf(sellerId)).sort()).toEqual(["CONFIRMED me open", "PROPOSED them open"]);
    expect(await pageOf(other.buyerId)).toEqual(["PROPOSED them open"]);
    expect(await pageOf(await person(tx, ["BUYER", "SELLER"]))).toEqual([]);
    // Putting the conversation away doesn't make anybody miss the tour.
    await buying.change(conversationId, { archived: true });
    expect(await pageOf(buyerId)).toHaveLength(2);
    expect((await browserOf(buyerId).list("tab=archived")).json.tours).toEqual({ ahead: 1, total: 2 });
    // Somebody who has to choose is told what else they have at that time.
    const second = await invite(tx, { profileId, propertyId: await home(tx, other.sellerId), sellerId: other.sellerId });
    await browserOf(buyerId).say(second.conversationId, "Hi");
    await other.selling.propose(second.conversationId, [ten]);
    const page = await myTours(buyerId);
    const [chosen, choosing] = [page.tours.find(({ tour }) => tour.status === "CONFIRMED")!, page.tours.find(({ chat }) => chat.id === second.conversationId)!];
    expect(choosing.tour.slots).toEqual([{ at: startsAt, clash: `tour of ${chosen.chat.home.name}` }]);
  }), 30_000);

  it("keeps a tour while the conversation is on hold", () => undone(async (tx) => {
    const { buyerId, sellerId } = await agreed(tx);
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: sellerId } });
    expect([await pageOf(buyerId), await pageOf(sellerId)]).toEqual([["CONFIRMED them hold"], ["CONFIRMED me hold"]]);
  }));

  it("shows the way there only while the home is the one of the invite", () => undone(async (tx) => {
    const { buyerId, propertyId, sellerId } = await agreed(tx);
    const homes = async () => (await Promise.all([buyerId, sellerId].map((id) => myTours(id)))).map(({ tours: [one] }) => one && [one.chat.home.isPast, one.chat.home.address]);
    const { addressLine1 } = await tx.sellerProperty.findUniqueOrThrow({ select: { addressLine1: true }, where: { id: propertyId } });
    expect(await homes()).toEqual([[undefined, addressLine1], [undefined, addressLine1]]);
    await tx.sellerProperty.update({ data: { addressLine1: "99 Secret Lane" }, where: { id: propertyId } });
    expect(await pageOf(buyerId)).toEqual(["CANCELLED them HOME_GONE"]);
    expect(await homes()).toEqual([[true, addressLine1], undefined]);
  }));

  it("tells who did not do it that a tour was called off, until something new takes its place or its time is over", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, sellerId, selling, tourId } = await agreed(tx);
    await selling.answer(conversationId, tourId, { answer: "cancel" });
    expect([await pageOf(buyerId), await pageOf(sellerId)]).toEqual([["CANCELLED them open"], []]);
    const { json: { id } } = await buying.propose(conversationId, [ten]);
    expect(await pageOf(buyerId)).toEqual(["PROPOSED me open"]);
    await buying.answer(conversationId, id, { answer: "cancel" });
    expect(await pageOf(buyerId)).toEqual(["CANCELLED them open"]);
    await tx.tour.update({ data: { startsAt: hoursFromNow(-3) }, where: { id: tourId } });
    expect(await pageOf(buyerId)).toEqual([]);
  }));

  it("also tells it when another time had been suggested before, until they agree on that one", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, sellerId, selling, tourId } = await agreed(tx);
    const other = inDays(4, "10:00");
    const { json: { id } } = await buying.propose(conversationId, [other]);
    await selling.answer(conversationId, tourId, { answer: "cancel" });
    expect([(await pageOf(buyerId)).sort(), await pageOf(sellerId)]).toEqual([["CANCELLED them open", "PROPOSED me open"], ["PROPOSED them open"]]);
    await selling.answer(conversationId, id, { answer: "confirm", at: fromPacificClock(other)!.toISOString() });
    expect(await pageOf(buyerId)).toEqual(["CONFIRMED me open"]);
  }));

  it("the end of a conversation calls its tour off, for whoever did not end it, and a block looks like any end", () => undone(async (tx) => {
    const pages = async ({ buyerId, sellerId }: { buyerId: string; sellerId: string }) => [await pageOf(buyerId), await pageOf(sellerId)];
    const [byBuyer, bySeller, blocked, archived, admin, before] = [await agreed(tx), await agreed(tx), await agreed(tx), await agreed(tx), await agreed(tx), await agreed(tx)];
    await as(byBuyer.buyerId, () => endConversation(null, form({ conversationId: byBuyer.conversationId })));
    expect(await pages(byBuyer)).toEqual([[], ["CANCELLED me ENDED_BY_OTHER"]]);
    await as(bySeller.sellerId, () => endConversation(null, form({ conversationId: bySeller.conversationId })));
    expect(await pages(bySeller)).toEqual([["CANCELLED them ENDED_BY_OTHER"], []]);
    await as(blocked.sellerId, () => block(null, form({ conversationId: blocked.conversationId })));
    expect(await pages(blocked)).toEqual([["CANCELLED them ENDED_BY_OTHER"], []]);
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: archived.propertyId } });
    expect(await pages(archived)).toEqual([["CANCELLED them HOME_GONE"], []]);
    await endDeals(tx, { actorId: null, inviteIds: [admin.inviteId], reason: "ADMIN" });
    expect(await pages(admin)).toEqual([["CANCELLED them ENDED"], ["CANCELLED me ENDED"]]);
    // The buyer called it off, and only then the seller ended everything: that is no news about the tour.
    await before.buying.answer(before.conversationId, before.tourId, { answer: "cancel" });
    await new Promise((later) => { setTimeout(later, 20); });
    await as(before.sellerId, () => endConversation(null, form({ conversationId: before.conversationId })));
    expect(await pages(before)).toEqual([[], []]);
  }), 60_000);

  it("ends with the last tour of each conversation, the newest first, a few at a time", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const propertyId = await home(tx, sellerId);
    const names = ["First Buyer", "Second Buyer", "Third Buyer"];
    for (const [index, name] of names.entries()) {
      const { profileId, userId } = await buyer(tx, name);
      const { conversationId } = await invite(tx, { profileId, propertyId, sellerId });
      await browserOf(userId).say(conversationId, "Hi");
      // Everybody was there twice.
      for (const days of [index + 1, index + 10]) {
        const startsAt = hoursFromNow(-24 * days);
        await tx.tour.create({
          data: { clientActionId: randomUUID(), conversationId, decidedAt: startsAt, durationMinutes: 30, proposedByUserId: userId, slots: [startsAt], startsAt, status: "DONE" },
        });
      }
    }
    const shown = async (past?: number) => {
      const page = await myTours(sellerId, past);
      return { past: page.past, tours: page.tours.map(({ chat, tour }) => [chat.person.name.split(" ")[0], Math.round((Date.now() - Date.parse(tour.startsAt!)) / 86_400_000)]) };
    };
    expect(await shown()).toEqual({ past: 3, tours: [["First", 1], ["Second", 2], ["Third", 3]] });
    expect(await shown(2)).toEqual({ past: 3, tours: [["First", 1], ["Second", 2]] });
  }), 30_000);
});
