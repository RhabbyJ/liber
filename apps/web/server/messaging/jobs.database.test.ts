import { describe, expect, it } from "vitest";
import { endTime } from "../../lib/format";
import type { Tx } from "../core/db";
import { blockPerson, endDeals } from "../deals/deals";
import { pass, sentLetter } from "../loi/letters.test-helper";
import { undone } from "../test/database";
import { jobs } from "./jobs";
import { inDays, openDeal } from "./routes.test-helper";

const HOUR = 3_600_000;
const run = async (name: "answer" | "holds" | "pick" | "tours") => {
  const job = { answer: "Remind people to answer", holds: "Tell people of holds", pick: "Remind people to pick a tour time", tours: "Remind of tours" }[name];
  for (let again = 0; again < 2; again += 1) await jobs.find((one) => one.name === job)!.run({ deadline: Date.now() + 5_000, now: new Date() });
};
const at = (hours: number) => new Date(Date.now() + hours * HOUR);
const forget = (tx: Tx, userIds: string[]) => tx.notification.deleteMany({ where: { userId: { in: userIds } } });
const bell = async (tx: Tx, userId: string) => (await tx.notification.findMany({ orderBy: { createdAt: "asc" }, where: { userId } })).map(({ type }) => type);
const mails = async (tx: Tx, userId: string) => (await tx.emailOutbox.findMany({ orderBy: { createdAt: "asc" }, where: { kind: { startsWith: "LETTER_" }, userId } })).map(({ kind }) => kind);

/** Everything that puts a chat on hold, and whom it is about. */
const CAUSES = {
  account: { about: "seller", set: (tx: Tx, { sellerId }: Deal, on: boolean) => tx.sellerAccess.update({ data: { status: on ? "SUSPENDED" : "APPROVED" }, where: { userId: sellerId } }) },
  home: { about: "seller", set: (tx: Tx, { propertyId }: Deal, on: boolean) => tx.sellerProperty.update({ data: { ownershipVerificationStatus: on ? "REJECTED" : "APPROVED" }, where: { id: propertyId } }) },
  profile: { about: "buyer", set: (tx: Tx, { profileId }: Deal, on: boolean) => tx.buyerProfile.update({ data: { hiddenAt: on ? new Date() : null }, where: { id: profileId } }) },
} as const;
type Deal = { buyerId: string; conversationId: string; profileId: string; propertyId: string; sellerId: string };

/** Two people who are in contact, with nothing in their bells yet. */
async function quiet(tx: Tx) {
  const deal = await openDeal(tx);
  await forget(tx, [deal.buyerId, deal.sellerId]);
  return deal;
}

describe("a chat on hold", () => {
  it.each(Object.keys(CAUSES) as (keyof typeof CAUSES)[])("by the %s: the other person hears it, and once more when it goes on, each time once", (cause) => undone(async (tx) => {
    const deal = await quiet(tx);
    const { about, set } = CAUSES[cause];
    const [other, whose] = about === "seller" ? [deal.buyerId, deal.sellerId] : [deal.sellerId, deal.buyerId];
    await run("holds");
    expect(await bell(tx, other)).toEqual([]);
    await set(tx, deal, true);
    await run("holds");
    expect([await bell(tx, other), await bell(tx, whose)]).toEqual([["DEAL_HELD"], []]);
    const [{ body, title }] = await tx.notification.findMany({ where: { userId: other } });
    expect([title.replace(/about .* is/, "about it is"), body]).toEqual(["Your chat about it is on hold", "We'll tell you when it goes on."]);
    await tx.notification.updateMany({ data: { readAt: new Date() }, where: { userId: other } });
    await set(tx, deal, false);
    await run("holds");
    expect([await bell(tx, other), await bell(tx, whose)]).toEqual([["DEAL_HELD", "DEAL_RESUMED"], []]);
    await set(tx, deal, true);
    await run("holds");
    expect(await bell(tx, other)).toEqual(["DEAL_HELD", "DEAL_HELD"]);
    // Nothing of theirs was running there, so no mail.
    expect([await mails(tx, other), await mails(tx, whose)]).toEqual([[], []]);
  }), 30_000);

  it("gets a mail when a letter waits there, with the end that a hold does not move", () => undone(async (tx) => {
    const deal = await sentLetter(tx);
    await forget(tx, [deal.buyerId, deal.sellerId]);
    const { currentRevision } = await tx.loiNegotiation.findUniqueOrThrow({ select: { currentRevision: true }, where: { id: deal.letterId } });
    await CAUSES.profile.set(tx, deal, true);
    await run("holds");
    expect([await bell(tx, deal.sellerId), await mails(tx, deal.sellerId), await mails(tx, deal.buyerId)]).toEqual([["DEAL_HELD"], ["LETTER_HELD"], []]);
    expect((await tx.notification.findFirstOrThrow({ where: { userId: deal.sellerId } })).body).toContain(`still runs out ${endTime(currentRevision!.responseDeadline)}.`);
    await CAUSES.profile.set(tx, deal, false);
    await run("holds");
    expect([await bell(tx, deal.sellerId), await mails(tx, deal.sellerId)]).toEqual([["DEAL_RESUMED"], ["LETTER_HELD", "LETTER_RESUMED"]]);
    // Once its time is over there is nothing to hurry for.
    await pass(tx, deal.letterId);
    await CAUSES.profile.set(tx, deal, true);
    await run("holds");
    expect(await mails(tx, deal.sellerId)).toHaveLength(2);
  }), 30_000);

  it("says nothing beside the word about a tour of the next two days, and nothing twice when that is on again", () => undone(async (tx) => {
    const deal = await quiet(tx);
    const { json: { id } } = await deal.selling.propose(deal.conversationId, [inDays(3, "10:00")]);
    await tx.tour.update({ data: { decidedAt: at(-60), decidedByUserId: deal.buyerId, slots: [at(47)], startsAt: at(47), status: "CONFIRMED" }, where: { id } });
    await forget(tx, [deal.buyerId, deal.sellerId]);
    await run("tours");
    expect(await bell(tx, deal.buyerId)).toEqual([]);
    await CAUSES.account.set(tx, deal, true);
    for (const name of ["holds", "tours", "holds"] as const) await run(name);
    expect(await bell(tx, deal.buyerId)).toEqual(["TOUR_HELD"]);
    await CAUSES.account.set(tx, deal, false);
    for (const name of ["holds", "tours", "holds"] as const) await run(name);
    expect(await bell(tx, deal.buyerId)).toEqual(["TOUR_REMINDER"]);
    // A second hold is news again, also to somebody who has read all of it.
    const read = () => tx.notification.updateMany({ data: { readAt: new Date() }, where: { userId: deal.buyerId } });
    for (const on of [true, false]) {
      await read();
      await CAUSES.account.set(tx, deal, on);
      for (const name of ["holds", "tours", "holds"] as const) await run(name);
    }
    expect(await bell(tx, deal.buyerId)).toEqual(["TOUR_REMINDER", "TOUR_HELD", "TOUR_REMINDER"]);
    expect(await tx.emailOutbox.count({ where: { kind: "TOUR_HELD", userId: deal.buyerId } })).toBe(2);
  }), 30_000);

  it("is not what a block or a suspension looks like: those end the chat, in the words of any other end", () => undone(async (tx) => {
    const [blocked, closed, suspended] = [await quiet(tx), await quiet(tx), await quiet(tx)];
    await blockPerson(tx, { blockedId: blocked.buyerId, blockerId: blocked.sellerId });
    await endDeals(tx, { actorId: closed.sellerId, inviteIds: [closed.inviteId], reason: "CLOSED_BY_SELLER" });
    await endDeals(tx, { actorId: null, inviteIds: [suspended.inviteId], reason: "ADMIN" });
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: suspended.sellerId } });
    await run("holds");
    await run("answer");
    const words = async ({ buyerId }: Deal) => (await tx.notification.findMany({ where: { userId: buyerId } })).map(({ body, title, type }) => [type, title.replace(/about .*/, ""), body]);
    expect(await words(blocked)).toEqual(await words(closed));
    expect(await bell(tx, suspended.buyerId)).toEqual(["DEAL_ENDED"]);
  }), 30_000);

  it("before the first answer is the matter of the invite, whose time stands still", () => undone(async (tx) => {
    const deal = await quiet(tx);
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
    await tx.invite.update({ data: { acceptedAt: null }, where: { id: deal.inviteId } });
    await tx.$executeRaw`SET LOCAL session_replication_role = origin`;
    await CAUSES.account.set(tx, deal, true);
    await run("holds");
    expect(await bell(tx, deal.buyerId)).toEqual([]);
  }));
});

describe("a message nobody answers", () => {
  /** Lets all the lines of a chat lie so many days back. */
  const silent = async (tx: Tx, conversationId: string, days: number) => {
    await tx.$executeRaw`UPDATE public."Conversation" SET "lastMessageAt" = timezone('utc', now()) - make_interval(hours => ${Math.round(days * 24)}::integer) WHERE id = ${conversationId}::uuid`;
  };

  it("is brought up once after three days, to whoever it waits for, until they answer and the next one waits", () => undone(async (tx) => {
    const deal = await quiet(tx);
    await silent(tx, deal.conversationId, 2.9);
    await run("answer");
    expect([await bell(tx, deal.sellerId), await bell(tx, deal.buyerId)]).toEqual([[], []]);
    await silent(tx, deal.conversationId, 3.1);
    await run("answer");
    expect([await bell(tx, deal.sellerId), await bell(tx, deal.buyerId)]).toEqual([["DEAL_SILENT"], []]);
    expect((await tx.notification.findFirstOrThrow({ where: { userId: deal.sellerId } })).title).toBe("Maya R. is waiting for your answer");
    // Another message into the same silence is no reason to say it again.
    await tx.notification.updateMany({ data: { readAt: new Date() }, where: { userId: deal.sellerId } });
    await deal.buying.say(deal.conversationId, "Is it still available?");
    await silent(tx, deal.conversationId, 4);
    await run("answer");
    expect(await bell(tx, deal.sellerId)).toEqual(["DEAL_SILENT"]);
    await deal.selling.say(deal.conversationId, "It is. When would you like to come?");
    await silent(tx, deal.conversationId, 4);
    await run("answer");
    expect([await bell(tx, deal.sellerId), await bell(tx, deal.buyerId)]).toEqual([["DEAL_SILENT"], ["DEAL_SILENT"]]);
    expect(await tx.emailOutbox.count({ where: { kind: "DEAL_SILENT" } })).toBe(0);
  }), 30_000);

  it("is left alone when it is old, when they want no word from this chat, on hold, and while something else goes on", () => undone(async (tx) => {
    const cases: Record<string, (deal: Awaited<ReturnType<typeof quiet>>) => Promise<unknown>> = {
      archived: ({ conversationId, selling }) => selling.change(conversationId, { archived: true }),
      held: (deal) => CAUSES.profile.set(tx, deal, true),
      muted: ({ conversationId, selling }) => selling.change(conversationId, { muted: true }),
      old: async () => {},
      toured: async ({ buying, conversationId }) => { await buying.propose(conversationId, [inDays(9, "10:00")]); await buying.say(conversationId, "I hope one of them suits you."); },
    };
    for (const [name, make] of Object.entries(cases)) {
      const deal = await quiet(tx);
      await make(deal);
      await forget(tx, [deal.buyerId, deal.sellerId]);
      await silent(tx, deal.conversationId, name === "old" ? 11 : 4);
      await run("answer");
      expect([name, await bell(tx, deal.sellerId)]).toEqual([name, []]);
    }
    const { conversationId, sellerId } = await sentLetter(tx);
    await forget(tx, [sellerId]);
    await silent(tx, conversationId, 4);
    await run("answer");
    expect(await bell(tx, sellerId)).toEqual([]);
  }), 40_000);

  it("says in the list whose answer it is", () => undone(async (tx) => {
    const { buying, conversationId, selling } = await openDeal(tx);
    const last = async (who: typeof buying) => { const { they, you } = (await who.open(conversationId)).json.chat.last; return [they, you]; };
    expect([await last(selling), await last(buying)]).toEqual([[true, false], [false, true]]);
    await selling.propose(conversationId, [inDays(3, "10:00")]);
    expect([await last(selling), await last(buying)]).toEqual([[false, false], [false, false]]);
  }));
});

describe("suggested times", () => {
  /** Suggested so many hours ago, for these times. */
  async function suggested(tx: Tx, hoursAgo: number, slots: number[]) {
    const deal = await quiet(tx);
    const { json: { id } } = await deal.selling.propose(deal.conversationId, slots.map((_, index) => inDays(3, `1${index}:00`)));
    await tx.tour.update({ data: { createdAt: at(-hoursAgo), slots: slots.map(at) }, where: { id } });
    await forget(tx, [deal.buyerId, deal.sellerId]);
    return { ...deal, id };
  }

  it.each<[string, number, number[], string[]]>([
    ["not yet two days before the first", 48, [49, 70], []],
    ["a day before the first", 48, [23, 70], ["TOUR_WAITING"]],
    ["not yet, when they came the day before", 1, [21], []],
    ["halfway, when they came the day before", 12, [11], ["TOUR_WAITING"]],
    ["when one of them has passed meanwhile", 48, [-1, 30], ["TOUR_WAITING"]],
  ])("are brought up to whoever should pick: %s", (_, hoursAgo, slots, expected) => undone(async (tx) => {
    const { buyerId, sellerId } = await suggested(tx, hoursAgo, slots);
    await run("pick");
    expect([await bell(tx, buyerId), await bell(tx, sellerId)]).toEqual([expected, []]);
  }), 30_000);

  it("are no longer brought up once they are taken back, and not on hold", () => undone(async (tx) => {
    const deal = await suggested(tx, 48, [20]);
    await CAUSES.home.set(tx, deal, true);
    await run("pick");
    expect(await bell(tx, deal.buyerId)).toEqual([]);
    await CAUSES.home.set(tx, deal, false);
    await run("pick");
    expect(await bell(tx, deal.buyerId)).toEqual(["TOUR_WAITING"]);
    expect((await deal.selling.answer(deal.conversationId, deal.id, { answer: "cancel" })).status).toBe(200);
    expect(await bell(tx, deal.buyerId)).toEqual([]);
  }), 30_000);
});
