import { prisma } from "@liber/db";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { endTime } from "../../lib/format";
import type { Tx } from "../core/db";
import { acceptDeal, blockPerson, dealState, endDeals, findMyDeal, lockMyDeal } from "../deals/deals";
import { as, buyer, form, home, invite, person, seller, undone, waitingDeal } from "../test/database";
import { scope } from "../test/transaction";
import { inviteBuyer } from "./actions";
import { invitesLeft, lockSender } from "./limits";

const opening = "SELLER_PRIVATE_VIEWING";
const told = async (tx: Tx, userId: string) => (await tx.notification.findMany({ select: { type: true }, where: { userId } })).map(({ type }) => type);

/** An approved seller with a ready home, and a buyer who is looking. */
async function pair(tx: Tx) {
  const sellerId = await seller(tx);
  const { profileId, userId: buyerId } = await buyer(tx);
  return { buyerId, homeId: await home(tx, sellerId), profileId, sellerId };
}
const send = ({ homeId, profileId, sellerId }: { homeId: string; profileId: string; sellerId: string }, more: Record<string, string> = {}) =>
  as(sellerId, () => inviteBuyer(null, form({ buyerProfileId: profileId, homeId, opening, ...more })));

/** Fills the last 24 hours; the first of them was sent `hoursAgo`. */
async function sendMany(tx: Tx, { count, homeId, hoursAgo, profileId, sellerId }: { count: number; homeId: string; hoursAgo: number; profileId: string; sellerId: string }) {
  for (let index = 0; index < count; index += 1) {
    const { inviteId } = await invite(tx, { profileId, propertyId: homeId, sellerId });
    await tx.$executeRaw`UPDATE public."Invite" SET "sentAt" = timezone('utc', now()) - make_interval(hours => ${index ? 1 : hoursAgo}::integer) WHERE id = ${inviteId}`;
    await tx.$executeRaw`SELECT app_private.end_invites(ARRAY[${inviteId}]::text[], 'WITHDRAWN', ${sellerId}::uuid)`;
  }
}

describe("sending an invite", () => {
  it("opens a chat with the seller's words, gives 48 hours, and tells the buyer", () => undone(async (tx) => {
    const { buyerId, ...rest } = await pair(tx);
    const result = await send(rest, { note: "  The roof is new.  " });
    expect(result).toMatchObject({ data: { conversationId: expect.any(String), inviteId: expect.any(String) }, ok: true });
    const { conversationId, inviteId } = (result as { data: { conversationId: string; inviteId: string } }).data;

    const words = "Hi Maya, I think this home could suit you. Would you like to come and see it?\n\nThe roof is new.";
    const sent = await tx.invite.findUniqueOrThrow({ where: { id: inviteId } });
    expect(sent).toMatchObject({ message: words, openingNote: "The roof is new.", openingTemplateKey: opening, openingTemplateVersion: 2, sellerId: rest.sellerId });
    expect(sent.expiresAt.getTime() - sent.sentAt.getTime()).toBe(48 * 3_600_000);
    expect(await tx.message.findMany({ select: { body: true, kind: true }, where: { conversationId } })).toEqual([{ body: words, kind: "INVITE" }]);
    expect(await tx.notification.findMany({ select: { body: true, href: true, type: true }, where: { userId: buyerId } }))
      .toEqual([{ body: `Reply by ${endTime(sent.expiresAt)}`, href: `/buyer/invites/${inviteId}`, type: "INVITE_RECEIVED" }]);
    expect(await tx.emailOutbox.count({ where: { kind: "INVITE_RECEIVED", userId: buyerId } })).toBe(1);
  }));

  it("sends one, however often the button is pressed", () => undone(async (tx) => {
    const { buyerId, ...rest } = await pair(tx);
    const first = await send(rest) as { data: { inviteId: string } };
    // The same press once more, because its answer got lost. Other words are another invite, and there is no second one.
    expect(await send(rest)).toEqual(first);
    expect(await send(rest, { note: "The roof is new." })).toMatchObject({ code: "DUPLICATE", ok: false });
    await tx.$executeRaw`UPDATE public."Invite" SET "sentAt" = "sentAt" - interval '11 minutes' WHERE id = ${first.data.inviteId}`;
    expect(await send(rest)).toMatchObject({ code: "DUPLICATE", ok: false });
    expect(await tx.invite.count({ where: { sellerId: rest.sellerId } })).toBe(1);
    expect(await told(tx, buyerId)).toEqual(["INVITE_RECEIVED"]);

    // Replied to: still open, so still no second one. Another home is fine.
    await acceptDeal(tx, await lockMyDeal(tx, buyerId, first.data));
    expect(await send(rest)).toMatchObject({ code: "DUPLICATE" });
    expect(await send({ ...rest, homeId: await home(tx, rest.sellerId) })).toMatchObject({ ok: true });
  }));

  it("is not told that an invite with a note was the same without one", () => undone(async (tx) => {
    const { buyerId, ...rest } = await pair(tx);
    void buyerId;
    expect(await send(rest, { note: "The roof is new." })).toMatchObject({ ok: true });
    expect(await send(rest)).toMatchObject({ code: "DUPLICATE", ok: false });
  }));

  it("asks nobody a second time for one press, but sends one that was withdrawn again", () => undone(async (tx) => {
    const { buyerId, ...rest } = await pair(tx);
    const end = async (reason: "BLOCKED" | "CLOSED_BY_BUYER" | "DECLINED" | "WITHDRAWN", sent: unknown) => endDeals(tx, {
      actorId: reason === "WITHDRAWN" ? rest.sellerId : buyerId, inviteIds: [(sent as { data: { inviteId: string } }).data.inviteId], reason,
    });
    await end("WITHDRAWN", await send(rest));
    const second = await send(rest);
    expect(second).toMatchObject({ ok: true });
    await end("DECLINED", second);
    // The browser asks again by itself after ten seconds without an answer. By then the buyer can have said no.
    expect(await send(rest)).toEqual({ code: "ANSWERED", message: "This invite was answered already. Nothing was sent again.", ok: false });
    expect(await tx.invite.count({ where: { sellerId: rest.sellerId } })).toBe(2);
    // Other words are a new invite, and so are the same ones a little later.
    expect(await send(rest, { note: "The roof is new." })).toMatchObject({ ok: true });
  }));

  it("closes an invite whose time is up before the next one, and tells both people", () => undone(async (tx) => {
    const old = await waitingDeal(tx);
    await tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 minute' WHERE id = ${old.inviteId}`;
    expect(await send({ homeId: old.propertyId, profileId: old.profileId, sellerId: old.sellerId })).toMatchObject({ ok: true });
    expect(dealState(await findMyDeal(tx, old.sellerId, old))).toMatchObject({ kind: "ended", reason: "EXPIRED" });
    expect(await told(tx, old.sellerId)).toEqual(["INVITE_EXPIRED"]);
    expect((await told(tx, old.buyerId)).sort()).toEqual(["INVITE_MISSED", "INVITE_RECEIVED"]);
  }));

  it("needs an approved seller and a ready home of their own", () => undone(async (tx) => {
    const { buyerId, homeId, profileId, sellerId } = await pair(tx);
    expect(await send({ homeId, profileId, sellerId: buyerId })).toMatchObject({ code: "NOT_FOUND" });
    const other = await seller(tx, "Other Seller");
    const foreign = await send({ homeId, profileId, sellerId: other });
    expect(foreign).toMatchObject({ code: "HOME_NOT_READY" });
    expect(await send({ homeId: "nothing", profileId, sellerId: other })).toEqual(foreign);

    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: homeId } });
    expect(await send({ homeId, profileId, sellerId })).toMatchObject({ code: "HOME_NOT_READY" });
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "APPROVED" }, where: { id: homeId } });
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: sellerId } });
    expect(await send({ homeId, profileId, sellerId })).toMatchObject({ code: "SELLER_NOT_READY" });
    expect(await tx.invite.count({ where: { buyerProfileId: profileId } })).toBe(0);
  }));

  it("answers a block, a pause, a hidden profile, a missing buyer and oneself with the same words", () => undone(async (tx) => {
    const { homeId, sellerId } = await pair(tx);
    const refusal = await send({ homeId, profileId: "nothing", sellerId });
    expect(refusal).toMatchObject({ code: "BUYER_GONE", ok: false });

    const blocker = await buyer(tx, "Bea Blocker");
    await blockPerson(tx, { blockedId: sellerId, blockerId: blocker.userId });
    const paused = await buyer(tx, "Paul Paused", { status: "PAUSED" });
    const hidden = await buyer(tx, "Hanna Hidden", { hiddenAt: new Date(), hiddenReason: "Test" });
    await tx.user.update({ data: { roles: ["BUYER", "SELLER"] }, where: { id: sellerId } });
    const self = await tx.buyerProfile.create({ data: { budgetMax: 1, homeTypes: ["HOME"], userId: sellerId }, select: { id: true } });
    for (const profileId of [blocker.profileId, paused.profileId, hidden.profileId, self.id]) expect(await send({ homeId, profileId, sellerId })).toEqual(refusal);
  }));

  it("takes no made-up opening and no contact details", () => undone(async (tx) => {
    const { buyerId, ...rest } = await pair(tx);
    void buyerId;
    expect(await send(rest, { opening: "MADE_UP" })).toMatchObject({ code: "INVALID", errors: { opening: "Choose how to begin." } });
    expect(await send(rest, { note: "Call me: 626-555-0123" })).toMatchObject({ code: "INVALID", errors: { note: expect.stringContaining("phone numbers") } });
    expect(await tx.invite.count({ where: { sellerId: rest.sellerId } })).toBe(0);
  }));
});

describe("25 invites in 24 hours", () => {
  it("counts every invite, also a withdrawn one, and says when the next is possible", () => undone(async (tx) => {
    const { homeId, profileId, sellerId } = await pair(tx);
    expect(await invitesLeft(sellerId)).toEqual({ days: 1, left: 25, most: 25, nextAt: null });
    await sendMany(tx, { count: 24, homeId, hoursAgo: 20, profileId, sellerId });
    expect(await invitesLeft(sellerId)).toMatchObject({ left: 1, nextAt: null });

    const last = await send({ homeId, profileId, sellerId });
    expect(last).toMatchObject({ ok: true });
    // Asked for again, it is not one too many.
    expect(await send({ homeId, profileId, sellerId })).toEqual(last);
    const { left, nextAt } = await invitesLeft(sellerId);
    expect(left).toBe(0);
    expect(Math.round((Date.parse(nextAt!) - Date.now()) / 3_600_000)).toBe(4);
    const another = await buyer(tx, "Paul Other");
    expect(await send({ homeId, profileId: another.profileId, sellerId })).toMatchObject({ code: "NONE_LEFT", message: expect.stringMatching(/The next one is possible on .+\sPT\./) });
    expect(await told(tx, another.userId)).toEqual([]);

    // The oldest leaves the 24 hours, and one is free again.
    await tx.$executeRaw`UPDATE public."Invite" SET "sentAt" = timezone('utc', now()) - interval '25 hours' WHERE "sellerId" = ${sellerId}::uuid AND "sentAt" < timezone('utc', now()) - interval '10 hours'`;
    expect(await send({ homeId, profileId: another.profileId, sellerId })).toMatchObject({ ok: true });
  }));

  it("is counted by one window at a time, so two cannot both send the last one", () => undone(async (tx) => {
    const { homeId, profileId, sellerId } = await pair(tx);
    expect(await send({ homeId, profileId, sellerId })).toMatchObject({ ok: true });
    // Another window has a connection of its own, and here it gives up waiting after a moment.
    const next = (id: string) => scope.exit(() => prisma.$transaction(async (other) => {
      await other.$executeRaw`SET LOCAL lock_timeout = '200ms'`;
      await lockSender(other, id);
    })).then(() => "goes ahead", (error: Error) => /lock timeout/.exec(error.message)?.[0]);
    expect(await next(sellerId)).toBe("lock timeout");
    expect(await next(randomUUID())).toBe("goes ahead");
  }));

  it("is each seller's own", () => undone(async (tx) => {
    const { homeId, profileId, sellerId } = await pair(tx);
    await sendMany(tx, { count: 25, homeId, hoursAgo: 2, profileId, sellerId });
    const other = await seller(tx, "Other Seller");
    expect(await send({ homeId: await home(tx, other), profileId, sellerId: other })).toMatchObject({ ok: true });
    expect(await as(await person(tx, ["BUYER"]), () => inviteBuyer(null, form({})))).toMatchObject({ code: "NOT_FOUND" });
  }));
});
