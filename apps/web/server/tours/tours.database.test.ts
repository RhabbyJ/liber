import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dateTime } from "../../lib/format";
import { fromPacificClock } from "../../lib/tour-times";
import type { Tx } from "../core/db";
import { endDeals, findMyDeal } from "../deals/deals";
import { jobs } from "../messaging/jobs";
import { browserOf, inDays, openDeal } from "../messaging/routes.test-helper";
import { home, invite, seller, undone, waitingDeal } from "../test/database";
import { busyTimes } from "./tours";

const told = async (tx: Tx, userId: string) => (await tx.notification.findMany({ orderBy: { createdAt: "asc" }, select: { type: true }, where: { userId } })).map(({ type }) => type);
const [ten, eleven] = [inDays(3, "10:00"), inDays(3, "11:00")];
const iso = (shown: string) => fromPacificClock(shown)!.toISOString();
const yes = (shown: string) => ({ answer: "confirm", at: iso(shown) });
type Deal = Awaited<ReturnType<typeof openDeal>>;
/** The tours of the conversation, as the buyer sees them, newest first. */
const tours = async ({ buying, conversationId }: Deal) => (await buying.open(conversationId)).json.tours.map(({ by, decidedBy, startsAt, status }) => [status, by, decidedBy, startsAt]);

afterEach(() => { vi.useRealTimers(); });

describe("unread", () => {
  it("is over with a yes on the page of all tours, unless there are words that page does not show", () => undone(async (tx) => {
    const { buying, conversationId, selling } = await openDeal(tx);
    const unread = async () => (await selling.list()).json.rows[0]!.unread;
    const agreeTo = async (time: string, note?: string) => {
      await selling.say(conversationId, "I have read everything until here.");
      const { json: { id } } = await buying.propose(conversationId, [time], note ? { note } : {});
      expect(await unread()).toBe(1);
      expect((await selling.answer(conversationId, id, yes(time))).status).toBe(200);
      return unread();
    };
    expect(await agreeTo(ten)).toBe(0);
    expect(await agreeTo(eleven, "I need a ramp. Is that possible?")).toBe(1);
  }));
});

describe("suggesting times", () => {
  it("tells the other person, and what is written with it is a message", () => undone(async (tx) => {
    const deal = await openDeal(tx);
    const { buyerId, conversationId, selling } = deal;
    const { json: { id }, status } = await selling.propose(conversationId, [eleven, ten, ten], { minutes: 60, note: "Please ring twice." });
    expect(status).toBe(200);
    const { json } = await deal.buying.open(conversationId);
    expect(json.lines.slice(-2)).toMatchObject([{ by: "them", event: "TOUR_PROPOSED", ref: id }, { by: "them", text: "Please ring twice." }]);
    expect(json.tours).toMatchObject([{ by: "them", decidedBy: null, id, minutes: 60, slots: [{ at: iso(ten) }, { at: iso(eleven) }], startsAt: null, status: "PROPOSED" }]);
    expect(await told(tx, buyerId)).toEqual(["TOUR_PROPOSED"]);
  }));

  it("sent twice is one proposal, and a new one replaces the one before", () => undone(async (tx) => {
    const deal = await openDeal(tx);
    const { buying, conversationId, selling } = deal;
    const clientActionId = randomUUID();
    const first = await selling.propose(conversationId, [ten], { clientActionId });
    expect((await selling.propose(conversationId, [ten], { clientActionId })).json).toEqual(first.json);
    expect((await buying.propose(conversationId, [ten], { clientActionId })).status).toBe(409);
    expect((await buying.propose(conversationId, [eleven])).status).toBe(200);
    expect((await tours(deal)).map(([status, by]) => `${status} ${by}`).sort()).toEqual(["PROPOSED me", "REPLACED them"]);
  }));

  it("from the buyer it answers the invite; the seller has to wait for that", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await waitingDeal(tx);
    expect(await browserOf(sellerId).propose(conversationId, [ten])).toMatchObject({ json: { code: "DEAL_CLOSED" }, status: 409 });
    expect((await browserOf(buyerId).propose(conversationId, [ten])).status).toBe(200);
    expect((await findMyDeal(tx, buyerId, { inviteId })).phase).toBe("OPEN");
    // One thing happened, so the seller hears about it once: that there are times to choose from.
    expect(await told(tx, sellerId)).toEqual(["TOUR_PROPOSED"]);
  }));

  it("sent again after its first time has come so near that nobody could suggest it any more, it is still the same proposal", () => undone(async (tx) => {
    const { buying, conversationId } = await openDeal(tx);
    const clientActionId = randomUUID();
    const first = await buying.propose(conversationId, [ten], { clientActionId });
    // Only the answer got lost.
    vi.useFakeTimers({ now: Date.parse(iso(ten)) - 29 * 60_000, toFake: ["Date"] });
    expect(await buying.propose(conversationId, [ten], { clientActionId })).toMatchObject({ json: first.json, status: 200 });
    expect((await buying.propose(conversationId, [ten])).json.error).toBe("Choose times at least 30 minutes from now.");
  }));

  it("does not take the time that is agreed already", () => undone(async (tx) => {
    const deal = await openDeal(tx);
    const { buying, conversationId, selling } = deal;
    const { json: { id } } = await selling.propose(conversationId, [ten]);
    await buying.answer(conversationId, id, yes(ten));
    for (const browser of [buying, selling]) {
      expect(await browser.propose(conversationId, [ten, eleven])).toMatchObject({ json: { error: "You have agreed on this time already. Choose another one." }, status: 400 });
    }
    expect(await tours(deal)).toEqual([["CONFIRMED", "them", "me", iso(ten)]]);
  }));

  it("only takes real times that lie ahead", () => undone(async (tx) => {
    const { buying, conversationId } = await openDeal(tx);
    const refused = async (...times: string[]) => (await buying.propose(conversationId, times)).json.error;
    expect(await refused()).toBe("Choose at least one time.");
    expect(await refused(inDays(1, "10:00"), inDays(2, "10:00"), inDays(3, "10:00"), inDays(4, "10:00"))).toBe("Choose up to 3 times.");
    expect(await refused("2026-01-02T10:00")).toBe("One of these times has passed. Choose a later one.");
    expect(await refused(inDays(61, "10:00"))).toBe("Choose times within the next 60 days.");
    expect(await refused("2027-02-30T10:00")).toBe("One of these times doesn't exist. Choose another one.");
    expect(await refused("tomorrow")).toBe("Choose a day and a time.");
    expect((await buying.propose(conversationId, [ten], { minutes: 45 })).status).toBe(400);
    // The last one that the dialog offers.
    expect((await buying.propose(conversationId, [inDays(59, "19:30")])).status).toBe(200);
  }));
});

describe("answering", () => {
  it("only the other person can accept, and only a time that was offered", () => undone(async (tx) => {
    const deal = await openDeal(tx);
    const { buyerId, buying, conversationId, sellerId, selling } = deal;
    const { json: { id } } = await selling.propose(conversationId, [ten]);
    expect(await selling.answer(conversationId, id, yes(ten))).toMatchObject({ json: { code: "FORBIDDEN" }, status: 403 });
    expect(await buying.answer(conversationId, id, yes(eleven))).toMatchObject({ json: { error: "Choose one of the times." }, status: 400 });
    expect(await buying.answer(conversationId, id, yes(ten))).toMatchObject({ json: { ok: true }, status: 200 });
    // The answer got lost on the way back and the browser asks again.
    expect((await buying.answer(conversationId, id, yes(ten))).status).toBe(200);
    expect(await tours(deal)).toEqual([["CONFIRMED", "them", "me", iso(ten)]]);
    expect(await told(tx, sellerId)).toEqual(["INVITE_ACCEPTED", "TOUR_CONFIRMED"]);
    expect(await told(tx, buyerId)).toEqual(["TOUR_PROPOSED"]);
    expect((await tx.notification.findFirstOrThrow({ where: { type: "TOUR_CONFIRMED", userId: sellerId } })).body).toContain(dateTime(iso(ten)));
  }));

  it("an agreed tour stands until a new time is accepted", () => undone(async (tx) => {
    const deal = await openDeal(tx);
    const { buying, conversationId, selling } = deal;
    const first = (await selling.propose(conversationId, [ten])).json.id;
    await buying.answer(conversationId, first, yes(ten));
    const second = (await buying.propose(conversationId, [eleven])).json.id;
    expect((await tours(deal)).map(([status]) => status).sort()).toEqual(["CONFIRMED", "PROPOSED"]);
    await selling.answer(conversationId, second, { answer: "decline" });
    expect((await buying.open(conversationId)).json.chat.tours).toMatchObject([{ id: first, startsAt: iso(ten), status: "CONFIRMED" }]);
    const third = (await buying.propose(conversationId, [eleven])).json.id;
    await selling.answer(conversationId, third, yes(eleven));
    expect((await buying.open(conversationId)).json.chat.tours).toMatchObject([{ id: third, startsAt: iso(eleven) }]);
    expect((await selling.answer(conversationId, first, { answer: "cancel" })).json.error).toBe("This tour has changed in the meantime.");
  }));

  it("either side can call off a tour, only the sender can take back times", () => undone(async (tx) => {
    const deal = await openDeal(tx);
    const { buyerId, buying, conversationId, sellerId, selling } = deal;
    const inList = async () => (await selling.list()).json.rows[0]!.last.text;
    const first = (await selling.propose(conversationId, [ten])).json.id;
    expect((await buying.answer(conversationId, first, { answer: "cancel" })).status).toBe(403);
    expect((await selling.answer(conversationId, first, { answer: "cancel" })).status).toBe(200);
    // The bell no longer asks for an answer that nobody can give.
    expect(await told(tx, buyerId)).toEqual([]);
    expect(await inList()).toBe("You took the suggestion back.");

    const second = (await selling.propose(conversationId, [ten])).json.id;
    await buying.answer(conversationId, second, yes(ten));
    // Nobody has to go because somebody else is being reviewed.
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: sellerId } });
    expect((await buying.propose(conversationId, [eleven])).status).toBe(409);
    expect((await buying.answer(conversationId, second, { answer: "cancel" })).status).toBe(200);
    expect((await told(tx, sellerId)).at(-1)).toBe("TOUR_CANCELLED");
    expect((await selling.open(conversationId)).json.lines.at(-1)).toMatchObject({ by: "them", event: "TOUR_CANCELLED", ref: second });
    expect(await inList()).toBe("Maya canceled the tour.");
  }));

  it("nothing can be answered after the end", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, inviteId, selling } = await openDeal(tx);
    const { json: { id } } = await selling.propose(conversationId, [ten]);
    await endDeals(tx, { actorId: buyerId, inviteIds: [inviteId], reason: "CLOSED_BY_BUYER" });
    expect((await buying.answer(conversationId, id, yes(ten))).json).toMatchObject({ code: "DEAL_CLOSED", error: "You ended this chat." });
  }));

  it("whoever has another tour at that time is told, and nobody else", () => undone(async (tx) => {
    const { buying, conversationId, profileId, sellerId: firstSellerId, selling } = await openDeal(tx);
    const { json: { id } } = await selling.propose(conversationId, [ten], { minutes: 90 });
    await buying.answer(conversationId, id, yes(ten));
    // The same buyer, with another seller's home.
    const sellerId = await seller(tx, "Omar Other");
    const other = await invite(tx, { profileId, propertyId: await home(tx, sellerId), sellerId });
    await buying.say(other.conversationId, "Hello Omar");
    await browserOf(sellerId).propose(other.conversationId, [eleven, inDays(3, "11:30")]);

    const { json: { chat: { home: { name } } } } = await buying.open(conversationId);
    expect((await buying.tours(other.conversationId)).json.busy).toEqual([{ at: iso(ten), minutes: 90, name: `tour of ${name}` }]);
    expect((await buying.open(other.conversationId)).json.tours[0]!.slots).toEqual([{ at: iso(eleven), clash: `tour of ${name}` }, { at: iso(inDays(3, "11:30")) }]);
    // To the seller of that home it is a tour with a person.
    expect(await busyTimes(firstSellerId)).toMatchObject([{ at: iso(ten), minutes: 90, name: "tour with Maya R." }]);
    const theirs = await browserOf(sellerId).open(other.conversationId);
    expect([theirs.text.includes(name), theirs.text.includes("clash")]).toEqual([false, false]);
    expect((await browserOf(sellerId).tours(other.conversationId)).json.busy).toEqual([]);
  }));
});

it("a tour both agreed on carries what the seller wrote last about how to get in", () => undone(async (tx) => {
  const { buyerId, buying, conversationId, selling } = await openDeal(tx);
  const wayIn = async () => (await buying.open(conversationId)).json.tours[0]!.wayIn;
  await selling.say(conversationId, "How to get in: Park on the street.");
  const { json: { id } } = await buying.propose(conversationId, [ten]);
  expect(await wayIn()).toBeUndefined();
  await selling.answer(conversationId, id, yes(ten));
  expect(await wayIn()).toBe("Park on the street.");
  await selling.say(conversationId, "How to get in: The gate is open. Ring at the blue door.");
  await buying.say(conversationId, "How to get in: is there a ramp?");
  await selling.say(conversationId, "Yes, there is.");
  expect(await wayIn()).toBe("The gate is open. Ring at the blue door.");
  expect((await buying.list()).json.rows[0]!.tours[0]!.wayIn).toBe("The gate is open. Ring at the blue door.");
  // It is one of the seller's messages, and goes with it.
  await tx.message.updateMany({ data: { moderationStatus: "REDACTED" }, where: { body: { contains: "blue door" }, conversationId, senderUserId: { not: buyerId } } });
  expect(await wayIn()).toBe("Park on the street.");
}));

describe("the calendar file", () => {
  it("is for the two people of an agreed tour, and has the address", () => undone(async (tx) => {
    const { buying, conversationId, propertyId, selling } = await openDeal(tx);
    const { json: { id } } = await selling.propose(conversationId, [ten]);
    expect((await buying.calendar(conversationId, id)).status).toBe(404);
    await buying.answer(conversationId, id, yes(ten));
    const { addressLine1 } = await tx.sellerProperty.findUniqueOrThrow({ where: { id: propertyId } });
    const file = (await buying.calendar(conversationId, id)).text;
    expect(file).toContain(`LOCATION:${addressLine1}\\, Pasadena\\, CA 91104`);
    expect(file).toMatch(/DESCRIPTION:With Nora E\.[\\\r]/);
    expect((await selling.calendar(conversationId, id)).text).toContain("With Maya R.");
    await buying.answer(conversationId, id, { answer: "cancel" });
    expect((await buying.calendar(conversationId, id)).status).toBe(404);
  }));
});

describe("the clock", () => {
  const run = async (name: string) => jobs.find((job) => job.name === name)!.run({ deadline: Date.now() + 5_000, now: new Date() });
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000);

  /** An agreed tour in so many hours, agreed on so many hours ago. */
  async function agreed(tx: Tx, startsIn: number, decidedAgo: number) {
    const deal = await openDeal(tx);
    const { json: { id } } = await deal.selling.propose(deal.conversationId, [ten]);
    await deal.buying.answer(deal.conversationId, id, yes(ten));
    await tx.tour.update({ data: { createdAt: at(-decidedAgo), decidedAt: at(-decidedAgo), slots: [at(startsIn)], startsAt: at(startsIn) }, where: { id } });
    await tx.notification.deleteMany({ where: { userId: { in: [deal.buyerId, deal.sellerId] } } });
    return { ...deal, tourId: id };
  }

  it("reminds both people once, the day before", () => undone(async (tx) => {
    const [soon, later, fresh, paused] = [await agreed(tx, 23, 48), await agreed(tx, 25, 48), await agreed(tx, 23, 1), await agreed(tx, 23, 48)];
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: paused.sellerId } });
    await run("Remind of tours");
    await run("Remind of tours");
    expect([await told(tx, soon.buyerId), await told(tx, soon.sellerId)]).toEqual([["TOUR_REMINDER"], ["TOUR_REMINDER"]]);
    for (const { buyerId, sellerId } of [later, fresh]) expect([await told(tx, buyerId), await told(tx, sellerId)]).toEqual([[], []]);

    // Nobody should go to a seller LiberDoor has just stopped, and whoever would, hears it again when the hold is over.
    expect([await told(tx, paused.buyerId), await told(tx, paused.sellerId)]).toEqual([["TOUR_HELD"], ["TOUR_HELD"]]);
    await tx.notification.updateMany({ data: { readAt: new Date() }, where: { userId: paused.sellerId } });
    await tx.sellerAccess.update({ data: { status: "APPROVED" }, where: { userId: paused.sellerId } });
    await run("Remind of tours");
    await run("Remind of tours");
    expect([await told(tx, paused.buyerId), await told(tx, paused.sellerId)]).toEqual([["TOUR_REMINDER"], ["TOUR_HELD", "TOUR_REMINDER"]]);
  }), 30_000);

  it("a hold is told however late the tour was agreed, and whoever calls it off has nothing of it left in the bell", () => undone(async (tx) => {
    const [held, coming] = [await agreed(tx, 2, 1), await agreed(tx, 23, 48)];
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: held.sellerId } });
    await run("Remind of tours");
    expect([await told(tx, held.buyerId), await told(tx, coming.buyerId)]).toEqual([["TOUR_HELD"], ["TOUR_REMINDER"]]);
    for (const { buying, conversationId, tourId } of [held, coming]) expect((await buying.answer(conversationId, tourId, { answer: "cancel" })).status).toBe(200);
    for (const { buyerId, sellerId } of [held, coming]) expect([await told(tx, buyerId), await told(tx, sellerId)]).toEqual([[], ["TOUR_CANCELLED"]]);
  }), 30_000);

  it("asks both people once how it goes on after a tour, unless it is long over or nobody can write", () => undone(async (tx) => {
    const [over, old, paused, ended] = [await agreed(tx, -1, 48), await agreed(tx, -49, 96), await agreed(tx, -1, 48), await agreed(tx, -1, 48)];
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: paused.sellerId } });
    await endDeals(tx, { actorId: null, inviteIds: [ended.inviteId], reason: "ADMIN" });
    await tx.notification.deleteMany({ where: { userId: { in: [ended.buyerId, ended.sellerId] } } });
    await run("Close past tours");
    await run("Close past tours");
    expect([await told(tx, over.buyerId), await told(tx, over.sellerId)]).toEqual([["TOUR_DONE"], ["TOUR_DONE"]]);
    for (const { buyerId, sellerId } of [old, paused, ended]) expect([await told(tx, buyerId), await told(tx, sellerId)]).toEqual([[], []]);
    const { json: { chat } } = await over.buying.open(over.conversationId);
    expect(chat).toMatchObject({ toured: expect.any(String), tours: [] });
  }), 30_000);

  it("a tour that has begun took place, also when they agree on the next one meanwhile", () => undone(async (tx) => {
    // The second one is over, but the job has not closed it yet.
    for (const deal of [await agreed(tx, -0.25, 48), await agreed(tx, -0.6, 48)]) {
      const { json: { id } } = await deal.buying.propose(deal.conversationId, [eleven]);
      expect((await deal.selling.answer(deal.conversationId, id, yes(eleven))).status).toBe(200);
      expect((await tours(deal)).map(([status]) => status)).toEqual(["CONFIRMED", "DONE"]);
      expect((await deal.buying.open(deal.conversationId)).json.chat).toMatchObject({ toured: expect.any(String), tours: [{ id }] });
    }
  }), 30_000);

  it("closes tours that are over and times nobody answered", () => undone(async (tx) => {
    const [over, running] = [await agreed(tx, -1, 48), await agreed(tx, -0.25, 48)];
    const missed = await openDeal(tx);
    const { json: { id } } = await missed.selling.propose(missed.conversationId, [ten, eleven]);
    await tx.tour.update({ data: { slots: [at(-3), at(-2)] }, where: { id } });
    await run("Close past tours");
    expect((await tours(over))[0]![0]).toBe("DONE");
    expect((await tours(running))[0]![0]).toBe("CONFIRMED");
    expect(await tours(missed)).toEqual([["CANCELLED", "them", null, null]]);
  }), 30_000);

  it("says once to both that suggested times have passed, unless that is days ago or nobody can write", () => undone(async (tx) => {
    const suggested = async (hours: number) => {
      const deal = await openDeal(tx);
      const { json: { id } } = await deal.selling.propose(deal.conversationId, [ten, eleven]);
      await tx.tour.update({ data: { slots: [at(hours - 1), at(hours)] }, where: { id } });
      return deal;
    };
    const [missed, old, paused] = [await suggested(-2), await suggested(-72), await suggested(-2)];
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: paused.sellerId } });
    const before = await told(tx, old.buyerId);
    await run("Close past tours");
    await run("Close past tours");
    // It takes the place of the times in her bell. His has the yes to his invite.
    expect([await told(tx, missed.buyerId), (await told(tx, missed.sellerId)).filter((type) => type.startsWith("TOUR"))]).toEqual([["TOUR_MISSED"], ["TOUR_MISSED"]]);
    for (const { buyerId } of [old, paused]) expect(await told(tx, buyerId)).toEqual(before);
  }), 30_000);
});
