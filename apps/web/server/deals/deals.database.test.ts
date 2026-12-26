import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { buyer, home, invite, person, refusal, seller, undone, waitingDeal, write } from "../test/database";
import {
  acceptDeal, blockPerson, dealsOf, dealState, endDeals, findMyDeal, lockMyDeal, requireOpen, unblockPerson, unfinishedDeals,
} from "./deals";

/** Every home of these tests has a number of its own in front of the same street. */
const notices = async (tx: Tx, userId: string) =>
  (await tx.notification.findMany({ orderBy: { createdAt: "asc" }, select: { title: true, type: true }, where: { userId } }))
    .map(({ title, type }) => `${type}: ${title.replace(/\d+ Test Grove Ave/, "the home")}`);
const lines = (tx: Tx, conversationId: string) => tx.message.findMany({ orderBy: { seq: "asc" }, select: { actorUserId: true, event: true, kind: true, seq: true }, where: { conversationId } });
async function openDeal(tx: Tx) {
  const deal = await waitingDeal(tx);
  await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
  return deal;
}

describe("a deal", () => {
  it("starts with the invite, waits for the buyer, and is open once they reply", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await waitingDeal(tx);
    const theirs = await findMyDeal(tx, buyerId, { inviteId });
    expect(theirs).toMatchObject({ conversationId, hold: null, otherId: sellerId, phase: "WAITING", role: "BUYER" });
    expect(theirs.sentAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(theirs.sentAt.getTime()).toBeLessThan(Date.now() + 60_000);
    expect(dealState(theirs).kind).toBe("waiting");
    expect(await lines(tx, conversationId)).toMatchObject([{ kind: "INVITE", seq: 1 }]);

    // Neither side can write freely before the reply.
    expect((await refusal(tx, () => write(tx, conversationId, sellerId))).message).toContain("takes no messages");
    expect((await refusal(tx, () => write(tx, conversationId, buyerId))).message).toContain("takes no messages");
    expect(() => requireOpen(theirs)).toThrow("Reply to keep this invite open.");

    await acceptDeal(tx, await lockMyDeal(tx, buyerId, { conversationId }));
    expect(await write(tx, conversationId, buyerId)).toMatchObject({ seq: 3 });
    expect(await write(tx, conversationId, sellerId)).toMatchObject({ seq: 4 });
    expect((await findMyDeal(tx, sellerId, { inviteId })).phase).toBe("OPEN");
    expect(await notices(tx, sellerId)).toEqual(["INVITE_ACCEPTED: Maya R. accepted your invite to the home"]);
    expect(await notices(tx, buyerId)).toEqual([]);
  }));

  it("is not there for anybody else", () => undone(async (tx) => {
    const { inviteId } = await waitingDeal(tx);
    const stranger = await person(tx, ["SELLER", "BUYER", "ADMIN"]);
    expect(await dealsOf(tx, stranger, { inviteIds: [inviteId] })).toEqual([]);
    expect(await refusal(tx, () => findMyDeal(tx, stranger, { inviteId }))).toMatchObject({ code: "NOT_FOUND" });
  }));

  it("knows that a buyer took their no back, until they are invited to the same home again", () => undone(async (tx) => {
    const { buyerId, inviteId, profileId, propertyId, sellerId } = await waitingDeal(tx);
    const state = async (id: string) => dealState(await findMyDeal(tx, sellerId, { inviteId: id }));
    await endDeals(tx, { actorId: buyerId, inviteIds: [inviteId], reason: "DECLINED" });
    expect(await state(inviteId)).toEqual({ at: expect.any(String), kind: "ended", reason: "DECLINED" });
    const { endedAt } = await tx.invite.update({ data: { stillInterestedAt: new Date() }, select: { endedAt: true }, where: { id: inviteId } });
    expect(await state(inviteId)).toEqual({ at: endedAt!.toISOString(), interestedAt: expect.any(String), kind: "ended", reason: "DECLINED" });
    const again = await invite(tx, { profileId, propertyId, sellerId });
    expect([await state(inviteId), await state(again.inviteId)]).toMatchObject([{ kind: "ended", reason: "DECLINED" }, { kind: "waiting" }]);
    expect(await state(inviteId)).not.toHaveProperty("interestedAt");
  }));

  it("only the buyer can accept, and only in time", () => undone(async (tx) => {
    const { inviteId, sellerId } = await waitingDeal(tx);
    expect(await refusal(tx, async () => acceptDeal(tx, await lockMyDeal(tx, sellerId, { inviteId })))).toMatchObject({ code: "DEAL_CLOSED" });

    const late = await waitingDeal(tx);
    await tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 minute' WHERE id = ${late.inviteId}`;
    const expired = await findMyDeal(tx, late.buyerId, late);
    expect(dealState(expired)).toMatchObject({ kind: "ended", reason: "EXPIRED" });
    expect(await refusal(tx, () => acceptDeal(tx, expired))).toMatchObject({ code: "DEAL_CLOSED", message: "This invite expired without a reply." });
  }));

  it("numbers lines without gaps, and a message sent twice keeps its number", () => undone(async (tx) => {
    const { buyerId, conversationId } = await openDeal(tx);
    const clientMessageId = randomUUID();
    const send = () => tx.$queryRaw<{ seq: number }[]>`
      INSERT INTO public."Message" ("conversationId", "senderUserId", kind, body, "clientMessageId") VALUES (${conversationId}::uuid, ${buyerId}::uuid, 'FREE_TEXT', 'Hi', ${clientMessageId}::uuid)
      ON CONFLICT ("conversationId", "clientMessageId") DO NOTHING RETURNING seq`;
    expect(await send()).toEqual([{ seq: 3 }]);
    expect(await send()).toEqual([]);
    expect(await write(tx, conversationId, buyerId)).toMatchObject({ seq: 4 });
    expect((await refusal(tx, () => tx.$executeRaw`UPDATE public."Message" SET body = 'changed' WHERE "conversationId" = ${conversationId}::uuid`)).message).toMatch(/immutable|cannot be changed/i);
  }));
});

describe("holds", () => {
  it("pause a deal while the seller, the buyer or the home is under review, and tell only the person concerned why", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, profileId, propertyId, sellerId } = await openDeal(tx);
    const states = async () => [dealState(await findMyDeal(tx, buyerId, { inviteId })), dealState(await findMyDeal(tx, sellerId, { inviteId }))];

    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: sellerId } });
    expect(await states()).toEqual([{ kind: "hold" }, { cause: "account", kind: "hold" }]);
    expect((await refusal(tx, () => write(tx, conversationId, buyerId))).message).toContain("takes no messages");
    await tx.sellerAccess.update({ data: { status: "APPROVED" }, where: { userId: sellerId } });

    await tx.buyerProfile.update({ data: { hiddenAt: new Date(), hiddenReason: "Test" }, where: { id: profileId } });
    expect(await states()).toEqual([{ cause: "profile", kind: "hold" }, { kind: "hold" }]);
    await tx.buyerProfile.update({ data: { hiddenAt: null, hiddenReason: null }, where: { id: profileId } });

    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: propertyId } });
    expect(await states()).toEqual([{ kind: "hold" }, { cause: "home", kind: "hold" }]);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "APPROVED" }, where: { id: propertyId } });

    // Pausing the profile only hides it from new sellers.
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    expect(await states()).toEqual([{ kind: "open" }, { kind: "open" }]);
    expect(await write(tx, conversationId, sellerId)).toMatchObject({ seq: 3 });
  }));
});

describe("endings", () => {
  it("end the conversation with its tours, once, and tell the other person", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await openDeal(tx);
    await tx.tour.create({ data: { clientActionId: randomUUID(), conversationId, durationMinutes: 30, proposedByUserId: sellerId, slots: [new Date(Date.now() + 86_400_000)] } });
    expect(await endDeals(tx, { actorId: buyerId, inviteIds: [inviteId], reason: "CLOSED_BY_BUYER" })).toEqual([inviteId]);
    expect(await endDeals(tx, { actorId: sellerId, inviteIds: [inviteId], reason: "CLOSED_BY_SELLER" })).toEqual([]);
    expect(dealState(await findMyDeal(tx, buyerId, { inviteId }))).toMatchObject({ reason: "ENDED_BY_YOU" });
    expect(dealState(await findMyDeal(tx, sellerId, { inviteId }))).toMatchObject({ reason: "ENDED_BY_OTHER" });
    expect(await tx.tour.findFirst({ where: { conversationId } })).toMatchObject({ status: "CANCELLED" });
    expect((await lines(tx, conversationId)).at(-1)).toMatchObject({ actorUserId: buyerId, event: "DEAL_ENDED" });
    expect((await notices(tx, sellerId)).at(-1)).toBe("DEAL_ENDED: Maya R. ended the chat about the home");
    expect(await notices(tx, buyerId)).toEqual([]);
    expect((await refusal(tx, () => write(tx, conversationId, buyerId))).message).toContain("takes no messages");
  }));

  it.each([
    ["DECLINED", "BUYER", "DECLINED_BY_YOU", "DECLINED", "INVITE_DECLINED"],
    ["WITHDRAWN", "SELLER", "WITHDRAWN", "WITHDRAWN_BY_YOU", "INVITE_WITHDRAWN"],
  ] as const)("%s reads right on both sides", (reason, by, toBuyer, toSeller, told) => undone(async (tx) => {
    const { buyerId, inviteId, sellerId } = await waitingDeal(tx);
    await endDeals(tx, { actorId: by === "BUYER" ? buyerId : sellerId, inviteIds: [inviteId], reason });
    expect(dealState(await findMyDeal(tx, buyerId, { inviteId }))).toMatchObject({ reason: toBuyer });
    expect(dealState(await findMyDeal(tx, sellerId, { inviteId }))).toMatchObject({ reason: toSeller });
    expect((await notices(tx, by === "BUYER" ? sellerId : buyerId)).map((text) => text.split(":")[0])).toEqual([told]);
    expect(await notices(tx, by === "BUYER" ? buyerId : sellerId)).toEqual([]);
  }));

  it("a block looks like any other ending to the blocked person, before and after a reply", () => undone(async (tx) => {
    const waiting = await waitingDeal(tx);
    await blockPerson(tx, { blockedId: waiting.sellerId, blockerId: waiting.buyerId });
    expect(dealState(await findMyDeal(tx, waiting.sellerId, waiting))).toMatchObject({ reason: "DECLINED" });
    expect(dealState(await findMyDeal(tx, waiting.buyerId, waiting))).toMatchObject({ reason: "BLOCKED_BY_YOU" });
    expect(await notices(tx, waiting.sellerId)).toEqual(["INVITE_DECLINED: Maya R. declined your invite to the home"]);

    const open = await openDeal(tx);
    await blockPerson(tx, { blockedId: open.buyerId, blockerId: open.sellerId });
    await blockPerson(tx, { blockedId: open.buyerId, blockerId: open.sellerId });
    expect(dealState(await findMyDeal(tx, open.buyerId, open))).toMatchObject({ reason: "ENDED_BY_OTHER" });
    expect(await notices(tx, open.buyerId)).toEqual(["DEAL_ENDED: Nora E. ended the chat about the home"]);

    // The seller can neither find nor invite them, and is told what they would be told about a paused profile.
    expect((await refusal(tx, () => invite(tx, open))).message).toContain("BUYER_GONE");
    await unblockPerson(tx, { blockedId: open.buyerId, blockerId: open.sellerId });
    await invite(tx, open);
  }));

  it("an invite whose time is up has expired, whatever happens before that is written down", () => undone(async (tx) => {
    const [blocked, moved, declined] = [await waitingDeal(tx), await waitingDeal(tx), await waitingDeal(tx)];
    const all = [blocked, moved, declined];
    await tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 minute' WHERE id = ANY (${all.map(({ inviteId }) => inviteId)}::text[])`;
    await blockPerson(tx, { blockedId: blocked.sellerId, blockerId: blocked.buyerId });
    await tx.sellerProperty.update({ data: { addressLine1: "9999 Another Street" }, where: { id: moved.propertyId } });
    await endDeals(tx, { actorId: declined.buyerId, inviteIds: [declined.inviteId], reason: "DECLINED" });
    for (const { buyerId, conversationId, inviteId, sellerId } of all) {
      for (const id of [buyerId, sellerId]) expect(dealState(await findMyDeal(tx, id, { inviteId }))).toMatchObject({ reason: "EXPIRED" });
      const { endedAt, endedByUserId, endReason, expiresAt } = await tx.invite.findUniqueOrThrow({ where: { id: inviteId } });
      expect({ endedAt, endedByUserId, endReason }).toEqual({ endedAt: expiresAt, endedByUserId: null, endReason: "EXPIRED" });
      expect((await lines(tx, conversationId)).at(-1)).toMatchObject({ actorUserId: null, event: "DEAL_ENDED" });
    }
  }));

  it("a home that changes its address or is archived ends its deals, typing it differently does not", () => undone(async (tx) => {
    const { buyerId, inviteId, propertyId, sellerId } = await openDeal(tx);
    const { addressLine1 } = await tx.sellerProperty.findUniqueOrThrow({ where: { id: propertyId } });
    await tx.sellerProperty.update({ data: { addressLine1: addressLine1!.toUpperCase().replace("AVE", "Avenue") }, where: { id: propertyId } });
    expect((await findMyDeal(tx, buyerId, { inviteId })).phase).toBe("OPEN");
    await tx.sellerProperty.update({ data: { addressLine1: "9999 Another Street" }, where: { id: propertyId } });
    expect(dealState(await findMyDeal(tx, buyerId, { inviteId }))).toMatchObject({ reason: "HOME_GONE" });
    expect(dealState(await findMyDeal(tx, sellerId, { inviteId }))).toMatchObject({ reason: "HOME_CHANGED_BY_YOU" });
    expect(await tx.sellerProperty.findUniqueOrThrow({ where: { id: propertyId } })).toMatchObject({ authorityAttestedAt: null, identityVersion: 2, ownershipVerificationStatus: "NOT_SUBMITTED" });
  }));
});

describe("who may invite whom", () => {
  it("refuses with one code per reason", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    const why = async (args: Partial<typeof deal>) => (await refusal(tx, () => invite(tx, { ...deal, ...args }))).message.match(/Invite refused: (\w+)/)?.[1];
    expect(await why({})).toBe("DUPLICATE");
    expect(await why({ sellerId: await person(tx, ["SELLER"]) })).toBe("SELLER_NOT_READY");
    expect(await why({ sellerId: await seller(tx) })).toBe("HOME_NOT_READY");
    const paused = await buyer(tx, "Paul Paused", { status: "PAUSED" });
    expect(await why({ profileId: paused.profileId })).toBe("BUYER_GONE");
    const other = await home(tx, deal.sellerId);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: other } });
    expect(await why({ propertyId: other })).toBe("HOME_NOT_READY");
  }));

  it("lets an invite that ran out be sent again, and knows what is still open", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    expect(await unfinishedDeals(tx, { propertyId: deal.propertyId })).toEqual([deal.inviteId]);
    await tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 minute' WHERE id = ${deal.inviteId}`;
    expect(await unfinishedDeals(tx, { sellerId: deal.sellerId })).toEqual([]);
    const again = await invite(tx, deal);
    expect(await unfinishedDeals(tx, { buyerProfileId: deal.profileId })).toEqual([again.inviteId]);
    expect(await unfinishedDeals(tx, { pair: [deal.buyerId, deal.sellerId] })).toEqual([again.inviteId]);
  }));
});
