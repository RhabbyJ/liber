import { afterEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, dealState, findMyDeal, lockMyDeal } from "../deals/deals";
import { as, form, invite, person, seller, undone, waitingDeal } from "../test/database";
import { declineInvite, seeInvite, withdrawInvite } from "./actions";

afterEach(() => { vi.unstubAllEnvs(); });

const told = async (tx: Tx, userId: string) => (await tx.notification.findMany({ select: { href: true, type: true }, where: { userId } })).map(({ href, type }) => `${type} ${href}`);
const decline = (who: string, inviteId: string) => as(who, () => declineInvite(null, form({ inviteId })));
const withdraw = (who: string, inviteId: string) => as(who, () => withdrawInvite(null, form({ inviteId })));
const see = (who: string, inviteId: string) => as(who, () => seeInvite(null, form({ inviteId, seq: 1 })));
const viewedAt = async (tx: Tx, id: string) => (await tx.invite.findUniqueOrThrow({ select: { viewedAt: true }, where: { id } })).viewedAt;
const runOut = (tx: Tx, id: string) => tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 minute' WHERE id = ${id}`;

describe("declining", () => {
  it("ends the invite, tells the seller once, also when it is asked for twice, and leaves room for another invite", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    const declined = { message: "Invite declined", ok: true };
    expect(await decline(deal.buyerId, deal.inviteId)).toEqual(declined);
    expect(await decline(deal.buyerId, deal.inviteId)).toEqual(declined);
    expect(await withdraw(deal.sellerId, deal.inviteId)).toMatchObject({ code: "DEAL_CLOSED", message: "The buyer declined this invite." });
    expect(dealState(await findMyDeal(tx, deal.sellerId, deal))).toMatchObject({ kind: "ended", reason: "DECLINED" });
    expect(await told(tx, deal.sellerId)).toEqual([`INVITE_DECLINED /messages/${deal.conversationId}`]);
    expect(await told(tx, deal.buyerId)).toEqual([]);
    await invite(tx, deal);
  }));

  it("is for the invited buyer only, and a stranger learns nothing", () => undone(async (tx) => {
    const { inviteId, sellerId } = await waitingDeal(tx);
    const stranger = await person(tx, ["BUYER"]);
    const missing = await decline(stranger, "nothing");
    expect(missing).toMatchObject({ code: "NOT_FOUND", ok: false });
    expect(await decline(stranger, inviteId)).toEqual(missing);
    expect(await decline(sellerId, inviteId)).toEqual(missing);
    // Somebody who also buys is still the seller of this one.
    await tx.user.update({ data: { roles: ["BUYER", "SELLER"] }, where: { id: sellerId } });
    expect(await decline(sellerId, inviteId)).toEqual(missing);
    expect(dealState(await findMyDeal(tx, sellerId, { inviteId })).kind).toBe("waiting");
  }));

  it("works while a review pauses the invite, but not after the reply or the deadline", () => undone(async (tx) => {
    const paused = await waitingDeal(tx);
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: paused.sellerId } });
    expect(await decline(paused.buyerId, paused.inviteId)).toMatchObject({ ok: true });

    const answered = await waitingDeal(tx);
    await acceptDeal(tx, await lockMyDeal(tx, answered.buyerId, answered));
    expect(await decline(answered.buyerId, answered.inviteId)).toMatchObject({ code: "CONFLICT" });
    expect((await findMyDeal(tx, answered.buyerId, answered)).phase).toBe("OPEN");

    const late = await waitingDeal(tx);
    await runOut(tx, late.inviteId);
    expect(await decline(late.buyerId, late.inviteId)).toMatchObject({ code: "DEAL_CLOSED", message: "This invite expired without a reply." });
    expect(await told(tx, late.sellerId)).toEqual([]);
  }));
});

describe("withdrawing", () => {
  it("ends an unanswered invite and tells the buyer, once", () => undone(async (tx) => {
    const { buyerId, inviteId, sellerId } = await waitingDeal(tx);
    expect(await withdraw(buyerId, inviteId)).toMatchObject({ code: "NOT_FOUND" });
    expect(await withdraw(await seller(tx, "Other Seller"), inviteId)).toMatchObject({ code: "NOT_FOUND" });
    const withdrawn = { message: "Invite withdrawn", ok: true };
    expect(await withdraw(sellerId, inviteId)).toEqual(withdrawn);
    expect(await withdraw(sellerId, inviteId)).toEqual(withdrawn);
    expect(await decline(buyerId, inviteId)).toMatchObject({ code: "DEAL_CLOSED", message: "The seller withdrew this invite." });
    expect(dealState(await findMyDeal(tx, buyerId, { inviteId }))).toMatchObject({ reason: "WITHDRAWN" });
    expect(await told(tx, buyerId)).toEqual([`INVITE_WITHDRAWN /buyer/invites/${inviteId}`]);
    expect(await told(tx, sellerId)).toEqual([]);
  }));

  it("comes too late once the buyer replied", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    expect(await withdraw(deal.sellerId, deal.inviteId)).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("replied in the meantime") });
    expect((await findMyDeal(tx, deal.sellerId, deal)).phase).toBe("OPEN");
  }));
});

describe("seeing", () => {
  it("counts the first look of the buyer, while the invite waits, and reads the conversation too", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await waitingDeal(tx);
    expect(await see(sellerId, inviteId)).toMatchObject({ code: "NOT_FOUND" });
    expect(await see(await person(tx, ["BUYER"]), inviteId)).toMatchObject({ code: "NOT_FOUND" });
    await tx.user.update({ data: { roles: ["BUYER", "SELLER"] }, where: { id: sellerId } });
    expect(await see(sellerId, inviteId)).toMatchObject({ code: "NOT_FOUND" });
    expect(await viewedAt(tx, inviteId)).toBeNull();

    expect(await see(buyerId, inviteId)).toMatchObject({ ok: true });
    const first = await viewedAt(tx, inviteId);
    expect(first).toBeInstanceOf(Date);
    await see(buyerId, inviteId);
    expect(await viewedAt(tx, inviteId)).toEqual(first);
    expect(await tx.conversationParticipant.findFirst({ select: { lastReadSeq: true }, where: { conversationId, userId: buyerId } })).toEqual({ lastReadSeq: 1 });

    const late = await waitingDeal(tx);
    await runOut(tx, late.inviteId);
    await see(late.buyerId, late.inviteId);
    expect(await viewedAt(tx, late.inviteId)).toBeNull();
  }));

  it("counts as well while messaging is switched off", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId } = await waitingDeal(tx);
    vi.stubEnv("LIBER_MESSAGING_V1_ENABLED", "false");
    expect(await see(buyerId, inviteId)).toMatchObject({ ok: true });
    expect(await viewedAt(tx, inviteId)).toBeInstanceOf(Date);
    expect(await tx.conversationParticipant.findFirst({ select: { lastReadSeq: true }, where: { conversationId, userId: buyerId } })).toEqual({ lastReadSeq: 1 });
  }));
});
