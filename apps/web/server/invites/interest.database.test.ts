import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, blockPerson, endDeals, lockMyDeal } from "../deals/deals";
import { as, form, invite, person, sessionUser, undone, waitingDeal } from "../test/database";
import { stillInterested } from "./actions";
import { receivedInvite } from "./received";
import { sendInvite } from "./send";
import { sentInvites } from "./sent";

type Deal = Awaited<ReturnType<typeof waitingDeal>>;
type Change = (tx: Tx, deal: Deal) => Promise<unknown>;

const press = (who: string, inviteId: string) => as(who, () => stillInterested(null, form({ inviteId })));
const by = (who: "buyerId" | "sellerId", reason: Parameters<typeof endDeals>[1]["reason"]): Change => (tx, deal) => endDeals(tx, { actorId: deal[who], inviteIds: [deal.inviteId], reason });
const decline = by("buyerId", "DECLINED");
const runOut: Change = (tx, { inviteId }) => tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 minute' WHERE id = ${inviteId}`;
const reply: Change = async (tx, { buyerId, inviteId }) => acceptDeal(tx, await lockMyDeal(tx, buyerId, { inviteId }));
const bell = async (tx: Tx, userId: string) => (await tx.notification.findMany({ select: { href: true, type: true }, where: { userId } })).map(({ href, type }) => `${type} ${href}`);
const formFor = ({ profileId, propertyId }: Deal) => `/seller/invite/${profileId}?home=${propertyId}`;

describe("still interested", () => {
  it.each([["a no", decline], ["silence", runOut]] as const)("after %s: the seller hears of it once, and can invite them again", (_, end) => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    const { buyerId, inviteId, profileId, propertyId, sellerId } = deal;
    await end(tx, deal);
    expect(await receivedInvite(buyerId, inviteId)).toMatchObject({ again: null, mayAsk: true });

    const answer = await press(buyerId, inviteId);
    expect(answer).toMatchObject({ message: "Nora knows that you're still interested", ok: true });
    expect(await press(buyerId, inviteId)).toEqual(answer);
    // It takes the place of "declined" and "expired".
    expect(await bell(tx, sellerId)).toEqual([`STILL_INTERESTED ${formFor(deal)}`]);
    expect(await receivedInvite(buyerId, inviteId)).toMatchObject({ mayAsk: false, state: { interestedAt: expect.any(String), kind: "ended" } });

    const { rows } = await sentInvites((await sessionUser(tx, sellerId))!, { show: "past", steps: 1 });
    expect(rows).toMatchObject([{ id: inviteId, next: "AGAIN", state: { interestedAt: expect.any(String) } }]);
    // The same words within ten minutes are a new invite now, not the same press of the button.
    const { inviteId: again } = await sendInvite(sellerId, { buyerProfileId: profileId, homeId: propertyId, note: undefined, opening: "SELLER_MORE_DETAILS" });
    expect(await receivedInvite(buyerId, inviteId)).toMatchObject({ again, mayAsk: false });
  }));

  it("is the buyer's to say, and a stranger learns nothing", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    await decline(tx, deal);
    const stranger = await person(tx, ["BUYER"]);
    const missing = await press(stranger, "nothing");
    expect(missing).toMatchObject({ code: "NOT_FOUND", ok: false });
    expect(await press(stranger, deal.inviteId)).toEqual(missing);
    await tx.user.update({ data: { roles: ["BUYER", "SELLER"] }, where: { id: deal.sellerId } });
    expect(await press(deal.sellerId, deal.inviteId)).toEqual(missing);
  }));

  it("a buyer whose own profile is away can see that this is why nobody invites them", () => undone(async (tx) => {
    const { buyerId, inviteId, profileId, ...deal } = await waitingDeal(tx);
    await runOut(tx, { buyerId, inviteId, profileId, ...deal });
    const online = async () => (await receivedInvite(buyerId, inviteId)).online;
    expect(await online()).toBe(true);
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    expect(await receivedInvite(buyerId, inviteId)).toMatchObject({ mayAsk: false, online: false });
  }));

  it("belongs to the latest invite for a home", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    await decline(tx, deal);
    const later = await invite(tx, deal);
    await tx.$executeRaw`UPDATE public."Invite" SET "sentAt" = "sentAt" - interval '1 hour' WHERE id = ${deal.inviteId}`;
    expect(await press(deal.buyerId, deal.inviteId)).toMatchObject({ code: "CONFLICT", message: "Nora has invited you again." });
    await decline(tx, { ...deal, ...later });
    expect(await receivedInvite(deal.buyerId, deal.inviteId)).toMatchObject({ again: later.inviteId, mayAsk: false });
    expect(await receivedInvite(deal.buyerId, later.inviteId)).toMatchObject({ again: null, mayAsk: true });
  }));

  const NEVER: [string, Change][] = [
    ["while it waits", async () => {}],
    ["while they are in contact", reply],
    ["after the seller withdrew it", by("sellerId", "WITHDRAWN")],
    ["after the buyer ended the chat", async (tx, deal) => { await reply(tx, deal); await by("buyerId", "CLOSED_BY_BUYER")(tx, deal); }],
    ["after 30 days", async (tx, deal) => { await decline(tx, deal); await tx.$executeRaw`UPDATE public."Invite" SET "endedAt" = "endedAt" - interval '31 days' WHERE id = ${deal.inviteId}`; }],
    ["once the home is archived", async (tx, deal) => { await decline(tx, deal); await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: deal.propertyId } }); }],
    ["once the home has another address", async (tx, deal) => { await decline(tx, deal); await tx.sellerProperty.update({ data: { addressLine1: "9999 Another Street" }, where: { id: deal.propertyId } }); }],
    ["while the seller is on hold", async (tx, deal) => { await decline(tx, deal); await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: deal.sellerId } }); }],
    ["while the buyer's profile is paused", async (tx, deal) => { await decline(tx, deal); await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: deal.profileId } }); }],
    ["once the buyer blocked the seller", async (tx, deal) => { await decline(tx, deal); await blockPerson(tx, { blockedId: deal.sellerId, blockerId: deal.buyerId }); }],
    ["once the seller blocked the buyer", async (tx, deal) => { await decline(tx, deal); await blockPerson(tx, { blockedId: deal.buyerId, blockerId: deal.sellerId }); }],
  ];
  // The same words every time: they may stand for a block.
  it.each(NEVER)("not %s", (_, change) => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    await change(tx, deal);
    expect(await receivedInvite(deal.buyerId, deal.inviteId)).toMatchObject({ again: null, mayAsk: false });
    expect(await press(deal.buyerId, deal.inviteId)).toMatchObject({ code: "CONFLICT", message: "Nora can't invite you to this home right now. Nothing was sent.", ok: false });
    expect((await bell(tx, deal.sellerId)).filter((line) => line.startsWith("STILL"))).toEqual([]);
  }));
});
