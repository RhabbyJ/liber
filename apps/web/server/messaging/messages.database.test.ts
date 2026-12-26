import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { endDeals, findMyDeal } from "../deals/deals";
import { buyer, undone, waitingDeal } from "../test/database";
import { countMessage, SEND } from "./limits";
import { browserOf, inDays, openDeal } from "./routes.test-helper";

const mails = (tx: Tx, userId: string) => tx.emailOutbox.findMany({ select: { idempotencyKey: true, status: true }, where: { kind: "MESSAGE", userId } });

describe("sending", () => {
  it("the buyer's first message accepts the invite, and tells the seller once", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await waitingDeal(tx);
    const sent = await browserOf(buyerId).say(conversationId, "  Hi Nora, I'd love to see it.\r\n\r\n");
    expect(sent.json.line).toMatchObject({ by: "me", seq: 3, text: "Hi Nora, I'd love to see it." });
    expect((await findMyDeal(tx, sellerId, { inviteId })).phase).toBe("OPEN");
    const { json } = await browserOf(sellerId).open(conversationId);
    expect(json.lines.map(({ by, event, seq }) => [seq, by, event])).toEqual([[1, "me", undefined], [2, "them", "INVITE_ACCEPTED"], [3, "them", undefined]]);
    expect(await tx.notification.count({ where: { userId: sellerId } })).toBe(1);
    expect(await mails(tx, sellerId)).toEqual([]);
  }));

  it("the same message sent again is still one message, even after the end", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, inviteId, selling } = await openDeal(tx);
    const id = randomUUID();
    const first = await buying.say(conversationId, "Is the roof new?", id);
    expect((await buying.say(conversationId, "Is the roof new?", id)).json).toEqual(first.json);
    // The other person cannot take an id that is in use, and learns nothing from trying.
    expect(await selling.say(conversationId, "Mine", id)).toMatchObject({ json: { code: "CONFLICT" }, status: 409 });
    await endDeals(tx, { actorId: buyerId, inviteIds: [inviteId], reason: "CLOSED_BY_BUYER" });
    expect((await buying.say(conversationId, "Is the roof new?", id)).json).toEqual(first.json);
    expect((await selling.open(conversationId)).json.lines.filter(({ text }) => text === "Is the roof new?")).toHaveLength(1);
  }));

  it("nobody writes before the reply, on hold, or after the end, and hears why", () => undone(async (tx) => {
    const waiting = await waitingDeal(tx);
    expect(await browserOf(waiting.sellerId).say(waiting.conversationId, "Hello?")).toMatchObject({
      json: { code: "DEAL_CLOSED", error: "You can write once the buyer replies." }, status: 409,
    });

    const { buyerId, buying, conversationId, inviteId, sellerId, selling } = await openDeal(tx);
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: sellerId } });
    expect((await buying.say(conversationId, "Hello?")).json.error).toBe("This chat is on hold. You can write again when the hold is lifted.");
    expect((await selling.say(conversationId, "Hello?")).json.error).toBe("Your seller account is on hold. Your account page says why.");
    await tx.sellerAccess.update({ data: { status: "APPROVED" }, where: { userId: sellerId } });
    expect((await selling.say(conversationId, "Hello again")).status).toBe(200);

    await endDeals(tx, { actorId: sellerId, inviteIds: [inviteId], reason: "CLOSED_BY_SELLER" });
    expect((await buying.say(conversationId, "Hello?")).json.error).toBe("The other person ended this chat.");
    expect((await browserOf(buyerId).open(conversationId)).json.chat.state).toMatchObject({ kind: "ended", reason: "ENDED_BY_OTHER" });
  }));

  it("a reply to an invite that ran out is refused in words", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId } = await waitingDeal(tx);
    await tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 second' WHERE id = ${inviteId}`;
    expect(await browserOf(buyerId).say(conversationId, "Am I late?")).toMatchObject({ json: { code: "DEAL_CLOSED", error: "This invite expired without a reply." }, status: 409 });
  }));

  it("takes up to 2,000 characters, counted as people count them, and says so when there are more", () => undone(async (tx) => {
    const { buying, conversationId } = await openDeal(tx);
    expect((await buying.say(conversationId, " \n ")).status).toBe(400);
    expect(await buying.say(conversationId, "x".repeat(2_001))).toMatchObject({ json: { error: "A message can have 2,000 characters. Send the rest in a second one." }, status: 400 });
    expect((await buying.say(conversationId, "🏡".repeat(2_000))).status).toBe(200);
  }));

  it("has a limit, and says when it is over", () => undone(async (tx) => {
    const { buying, conversationId } = await openDeal(tx);
    const answers = [];
    for (let index = 0; index < SEND.max; index += 1) answers.push(await buying.say(conversationId, `Message ${index}`));
    expect(answers.map(({ status }) => status)).toEqual([...Array.from({ length: SEND.max - 1 }, () => 200), 429]);
    expect(answers.at(-1)!.json.error).toMatch(/Try again in \d+ (minute|seconds)\./);
  }), 30_000);

  it("stops at 120 an hour in one chat and 500 a day, and tour times count", () => undone(async (tx) => {
    const { buyerId, buying, conversationId } = await openDeal(tx); // one message is sent
    for (let sent = 1; sent < 120; sent += 1) await countMessage(buyerId, conversationId);
    expect((await buying.say(conversationId, "One more")).status).toBe(429);
    expect((await buying.propose(conversationId, [inDays(2, "10:00")])).status).toBe(429);
    for (let sent = 122; sent < 500; sent += 1) await countMessage(buyerId, randomUUID()); // both tries counted
    await expect(countMessage(buyerId, randomUUID())).rejects.toMatchObject({ code: "RATE_LIMITED" });
  }), 30_000);
});

describe("mail about a message", () => {
  it("one per silence, and none to somebody who muted the conversation", () => undone(async (tx) => {
    const { buyerId, buying, conversationId, sellerId, selling } = await openDeal(tx);
    await selling.say(conversationId, "Hi Maya");
    await selling.say(conversationId, "When would suit you?");
    const first = await mails(tx, buyerId);
    expect(first).toMatchObject([{ status: "PENDING" }]);
    // She looks, says nothing, and he writes again: a new silence. The mail about the one before has not gone out, and never does.
    await buying.read(conversationId, 5);
    await selling.say(conversationId, "Saturday is free too.");
    const second = await mails(tx, buyerId);
    expect(second).toMatchObject([{ status: "PENDING" }]);
    // She has no time now, and marks it as unread. That is no reason to keep the next one from her.
    await buying.read(conversationId, 6);
    await buying.change(conversationId, { unread: true });
    await selling.say(conversationId, "Or Sunday.");
    const third = await mails(tx, buyerId);
    expect(third).toMatchObject([{ status: "PENDING" }]);
    expect(new Set([...first, ...second, ...third].map(({ idempotencyKey }) => idempotencyKey)).size).toBe(3);

    await selling.change(conversationId, { muted: true });
    await buying.say(conversationId, "Saturday works.");
    expect(await mails(tx, sellerId)).toEqual([]);
  }));

  it("one that could not be sent makes room for the next, and one that was sent does not", () => undone(async (tx) => {
    const { buyerId, conversationId, selling } = await openDeal(tx);
    await selling.say(conversationId, "Hi Maya");
    const became = (status: "CANCELLED" | "SENT") => tx.emailOutbox.updateMany({ data: { status }, where: { kind: "MESSAGE", userId: buyerId } });
    await became("CANCELLED");
    await selling.say(conversationId, "Are you there?");
    expect(await mails(tx, buyerId)).toMatchObject([{ status: "PENDING" }]);
    await became("SENT");
    await selling.say(conversationId, "Saturday is free.");
    expect(await mails(tx, buyerId)).toMatchObject([{ status: "SENT" }]);
  }));
});

describe("strangers", () => {
  it("get the same answer for a conversation of others as for one that does not exist", () => undone(async (tx) => {
    const { buying, conversationId } = await openDeal(tx);
    const tourId = (await buying.propose(conversationId, [inDays(2, "10:00")])).json.id;
    const stranger = browserOf((await buyer(tx, "Eve Stranger")).userId);
    const attempts = (id: string) => [
      () => stranger.open(id), () => stranger.open(id, "after=0"), () => stranger.say(id, "Hello"), () => stranger.read(id, 1), () => stranger.change(id, { muted: true }),
      () => stranger.tours(id), () => stranger.propose(id, [inDays(3, "10:00")]), () => stranger.answer(id, tourId, { answer: "decline" }), () => stranger.calendar(id, tourId),
    ];
    const missing = attempts(randomUUID());
    for (const [index, attempt] of attempts(conversationId).entries()) {
      const answer = await attempt();
      expect(answer.status).toBe(404);
      expect(answer).toEqual(await missing[index]!());
    }
    expect((await stranger.open("not-an-id")).status).toBe(404);
    expect((await stranger.list(`ids=${conversationId}`)).json).toMatchObject({ rows: [] });
    expect((await stranger.list("q=roof")).json.rows).toEqual([]);
  }));
});
