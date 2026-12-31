import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { endDeals } from "../deals/deals";
import { person, undone } from "../test/database";
import { endLetter } from "./answer";
import { letterCounts, lettersAt, lettersOf, openLetters } from "./letters";
import { openDeal, pass, READY, rival, seen, sentLetter, submit } from "./letters.test-helper";
import { myLetters } from "./list";
import { readExchange } from "./read";
import { sendLetter } from "./send";
import { startLetter } from "./start";

describe("the lines of a chat about letters", () => {
  it("each lead to the version they are about, and say its price", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, sellerId } = await sentLetter(tx);
    // A line from before only kept the letter. As long as there is one version, it can be about no other.
    expect((await lettersAt(sellerId, [letterId])).get(letterId)).toEqual({ href: `/negotiations/${letterId}`, price: "$1,100,000" });
    await submit(tx, sellerId, letterId, { price: 118_000_000 });
    const { letterId: corrected } = await submit(tx, sellerId, letterId, { price: 115_000_050 });
    await pass(tx, corrected);
    const { letterId: newest } = await sendLetter(buyerId, { ...await seen(tx, corrected), version: null });
    await endLetter(sellerId, "decline", await seen(tx, newest));

    const lines = await tx.message.findMany({ orderBy: { seq: "asc" }, select: { event: true, refId: true }, where: { conversationId, event: { not: "INVITE_ACCEPTED" }, kind: "SYSTEM" } });
    const about = await lettersAt(buyerId, lines.map(({ refId }) => refId!));
    expect(lines.map(({ event, refId }) => [event, about.get(refId!)])).toEqual([
      ["LOI_SUBMITTED", { about: undefined, href: `/negotiations/${letterId}?version=1`, price: "$1,100,000" }],
      ["LOI_COUNTERED", { about: "counter", href: `/negotiations/${letterId}?version=2`, price: "$1,180,000" }],
      ["LOI_CORRECTED", { about: "counter", href: `/negotiations/${corrected}?version=3`, price: "$1,150,000.50" }],
      ["LOI_EXPIRED", { about: "counter", href: `/negotiations/${corrected}?version=3`, price: "$1,150,000.50" }],
      ["LOI_SUBMITTED", { about: "again", href: `/negotiations/${newest}`, price: "$1,150,000.50" }],
      ["LOI_DECLINED", { about: "again", href: `/negotiations/${newest}`, price: "$1,150,000.50" }],
    ]);
    expect((await lettersAt(sellerId, [letterId])).get(letterId)).toEqual({ href: `/negotiations/${letterId}`, price: null });
    // Nobody else learns a price, and nothing is asked for no lines.
    const refs = [letterId, `${letterId}:1`, `${letterId}:99`, `${conversationId}:1`];
    expect([(await lettersAt(await person(tx, ["ADMIN", "BUYER", "SELLER"]), refs)).size, [...(await lettersAt(buyerId, refs)).keys()], (await lettersAt(buyerId, [])).size]).toEqual([0, refs.slice(0, 2), 0]);
  }));
});

it("ends with its chat, and is called that everywhere", () => undone(async (tx) => {
  const deal = await sentLetter(tx);
  await endDeals(tx, { actorId: deal.buyerId, inviteIds: [deal.inviteId], reason: "CLOSED_BY_BUYER" });
  for (const userId of [deal.buyerId, deal.sellerId]) expect((await myLetters(userId)).past).toMatchObject([{ id: deal.letterId, label: "Ended", turn: null }]);
}));

describe("a letter on hold", () => {
  it("waits for nobody in any list, but says when its time is up", () => undone(async (tx) => {
    const deal = await sentLetter(tx);
    const other = await rival(tx, deal, "Omar Haddad");
    const agreed = await rival(tx, deal, "Ida Berg");
    await endLetter(deal.sellerId, "agree", await seen(tx, agreed.letterId));
    const hide = (userId: string) => tx.buyerProfile.update({ data: { hiddenAt: new Date() }, select: { id: true }, where: { userId } });
    const before = (await myLetters(deal.sellerId)).open.find(({ id }) => id === deal.letterId)!;
    expect(before).toMatchObject({ label: "Your turn to answer", runsOut: null, turn: "you" });

    await hide(deal.buyerId);
    await hide(agreed.buyerId);
    const { open, turns } = await myLetters(deal.sellerId);
    // The one that can be answered comes first.
    expect(open[0]).toMatchObject({ id: other.letterId, label: "Your turn to answer" });
    expect(open.find(({ id }) => id === deal.letterId)).toMatchObject({ deadline: null, label: "On hold", runsOut: before.deadline, state: "mine", tone: "wait", turn: null });
    // Nothing is left to do about terms both have agreed on.
    expect(open.find(({ id }) => id === agreed.letterId)).toMatchObject({ label: "Terms aligned", runsOut: null });
    expect(turns.SELLER).toBe(1);
    expect((await letterCounts(deal.sellerId)).byHome.get(deal.propertyId)).toEqual({
      agreed: [{ conversationId: agreed.conversationId, id: agreed.letterId, state: "aligned" }], onHold: 1, open: 3, runsOut: before.deadline, yourTurn: 1,
    });
    expect((await lettersOf(deal.sellerId, [deal.conversationId])).get(deal.conversationId)).toMatchObject({ deadline: null, label: "On hold", turn: null });
    expect((await myLetters(deal.buyerId)).open).toMatchObject([{ label: "On hold", runsOut: before.deadline, turn: null }]);
  }));

  it("is over once its time is up, like any other", () => undone(async (tx) => {
    const deal = await sentLetter(tx, { price: READY.price! + 100 });
    await tx.buyerProfile.update({ data: { hiddenAt: new Date() }, select: { id: true }, where: { userId: deal.buyerId } });
    await pass(tx, deal.letterId);
    expect(await myLetters(deal.sellerId)).toMatchObject({ open: [], past: [{ label: "Expired", runsOut: null }] });
  }));
});

describe("terms both agreed on", () => {
  it("count as long as the chat goes on, also during a hold, and belong to the past once it has ended", () => undone(async (tx) => {
    const deal = await sentLetter(tx);
    const agreed = await rival(tx, deal, "Omar Haddad");
    await endLetter(deal.sellerId, "agree", await seen(tx, agreed.letterId));
    const stands = async () => {
      const { open, past } = await myLetters(deal.sellerId);
      const { agreedWith, forHome } = await readExchange(deal.sellerId, deal.letterId);
      const { byHome, open: count } = await letterCounts(deal.sellerId);
      return { agreedWith, counts: [count, byHome.get(deal.propertyId)!.open, forHome], open: open.map(({ label }) => label), past: past.map(({ label }) => label) };
    };
    const goesOn = { agreedWith: ["Omar"], counts: [2, 2, 2], open: ["Your turn to answer", "Terms aligned"], past: [] };
    expect(await stands()).toEqual(goesOn);
    await tx.buyerProfile.update({ data: { hiddenAt: new Date() }, select: { id: true }, where: { userId: agreed.buyerId } });
    expect(await stands()).toEqual(goesOn);
    // Only the seller learns that there is somebody else.
    expect(await readExchange(deal.buyerId, deal.letterId)).toMatchObject({ agreedWith: [], forHome: 0 });

    const { inviteId } = await tx.conversation.findUniqueOrThrow({ select: { inviteId: true }, where: { id: agreed.conversationId } });
    await endDeals(tx, { actorId: agreed.buyerId, inviteIds: [inviteId], reason: "CLOSED_BY_BUYER" });
    expect(await stands()).toEqual({ agreedWith: [], counts: [1, 1, 1], open: ["Your turn to answer"], past: ["Ended after terms aligned"] });
    expect(await myLetters(agreed.buyerId)).toMatchObject({ open: [], past: [{ label: "Ended after terms aligned" }], pastTotal: 1 });
    expect(await letterCounts(agreed.buyerId)).toMatchObject({ open: 0, total: 1 });
  }));
});

describe("a mail that the chat about a letter is over", () => {
  /** Who gets one once the seller has archived the home. */
  const mails = async (tx: Tx, { buyerId, inviteId, sellerId }: { buyerId: string; inviteId: string; sellerId: string }) => {
    await endDeals(tx, { actorId: sellerId, inviteIds: [inviteId], reason: "HOME_ARCHIVED" });
    return (await tx.emailOutbox.findMany({ select: { userId: true }, where: { kind: "LETTER_OVER", userId: { in: [buyerId, sellerId] } } })).map(({ userId }) => userId);
  };

  it("goes to whoever did not end it, with a letter that waits or is agreed on", () => undone(async (tx) => {
    const waiting = await sentLetter(tx);
    expect(await mails(tx, waiting)).toEqual([waiting.buyerId]);
    const agreed = await sentLetter(tx);
    await endLetter(agreed.sellerId, "agree", await seen(tx, agreed.letterId));
    expect(await mails(tx, agreed)).toEqual([agreed.buyerId]);
  }));

  it("goes to nobody without a letter, or when the mail about their tour says it", () => undone(async (tx) => {
    expect(await mails(tx, await openDeal(tx))).toEqual([]);
    const deal = await sentLetter(tx);
    const at = new Date(Date.now() + 24 * 3_600_000);
    await tx.tour.create({
      data: { clientActionId: randomUUID(), conversationId: deal.conversationId, decidedAt: new Date(), decidedByUserId: deal.buyerId, durationMinutes: 60, proposedByUserId: deal.sellerId, slots: [at], startsAt: at, status: "CONFIRMED" },
    });
    expect(await mails(tx, deal)).toEqual([]);
  }));
});

describe("the letters that end with a home", () => {
  it("tells its seller which are agreed on and whose turn it is in the others", () => undone(async (tx) => {
    const deal = await sentLetter(tx);
    const agreed = await rival(tx, deal, "Omar Haddad");
    await endLetter(deal.sellerId, "agree", await seen(tx, agreed.letterId));
    const answered = await rival(tx, deal, "Ida Berg");
    await submit(tx, deal.sellerId, answered.letterId, { price: 112_000_000 });
    const over = await rival(tx, deal, "Lee Chen");
    await endLetter(deal.sellerId, "decline", await seen(tx, over.letterId));

    const conversationIds = [deal, agreed, answered, over].map(({ conversationId }) => conversationId);
    const sorted = (letters: { conversationId: string }[]) => letters.sort((a, b) => conversationIds.indexOf(a.conversationId) - conversationIds.indexOf(b.conversationId));
    expect(sorted(await openLetters(tx, deal.sellerId, conversationIds))).toEqual([
      { conversationId: deal.conversationId, state: "mine" }, { conversationId: agreed.conversationId, state: "aligned" }, { conversationId: answered.conversationId, state: "theirs" },
    ]);
    // Only for the seller, and only while an answer can still come in time.
    expect(await openLetters(tx, deal.buyerId, conversationIds)).toEqual([]);
    expect(await openLetters(tx, deal.sellerId, [])).toEqual([]);
    await pass(tx, deal.letterId);
    expect(await openLetters(tx, deal.sellerId, [deal.conversationId])).toEqual([]);
  }));

  it("says nothing about a letter the buyer has only begun", () => undone(async (tx) => {
    const { buyerId, conversationId, sellerId } = await openDeal(tx);
    await startLetter(buyerId, conversationId);
    expect(await openLetters(tx, sellerId, [conversationId])).toEqual([]);
  }));
});
