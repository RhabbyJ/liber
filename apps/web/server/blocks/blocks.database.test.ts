import { describe, expect, it } from "vitest";
import { blockPerson } from "../deals/deals";
import { as, buyer, form, invite, person, refusal, seller, undone, waitingDeal } from "../test/database";
import { block, unblock } from "./actions";
import { blockedPeople } from "./blocks";

describe("blocking", () => {
  it("ends the deal, can be undone, and never works on strangers", () => undone(async (tx) => {
    const deal = await waitingDeal(tx);
    const stranger = await person(tx, ["BUYER"]);
    expect(await as(stranger, () => block(null, form({ inviteId: deal.inviteId })))).toMatchObject({ code: "NOT_FOUND", ok: false });
    expect(await as(deal.buyerId, () => block(null, form({ inviteId: deal.inviteId })))).toEqual({ message: "Nora E. is blocked.", ok: true });
    expect((await refusal(tx, () => invite(tx, deal))).message).toContain("BUYER_GONE");

    const [{ person: blocked }] = await blockedPeopleOf(deal.buyerId);
    expect(blocked.name).toBe("Nora E.");
    expect(JSON.stringify(blocked)).not.toContain(deal.sellerId);
    expect(await as(deal.sellerId, () => unblock(null, form({ code: blocked.code })))).toMatchObject({ code: "NOT_FOUND" });
    expect(await as(deal.buyerId, () => unblock(null, form({ code: blocked.code })))).toMatchObject({ ok: true });
    await invite(tx, deal);
  }));

  it("by profile is for people who may see buyers", () => undone(async (tx) => {
    const { sellerId } = await waitingDeal(tx);
    const other = await buyer(tx, "Paul Other");
    expect(await as(other.userId, () => block(null, form({ buyerProfileId: other.profileId })))).toMatchObject({ code: "NOT_FOUND" });
    expect(await as(sellerId, () => block(null, form({ buyerProfileId: other.profileId })))).toEqual({ message: "Paul O. is blocked.", ok: true });
    // The answer to the first one got lost on its way.
    expect(await as(sellerId, () => block(null, form({ buyerProfileId: other.profileId })))).toEqual({ message: "Paul O. is blocked.", ok: true });
    expect(await as(sellerId, () => block(null, form({ buyerProfileId: "nobody" })))).toMatchObject({ code: "NOT_FOUND" });
    expect(await as(sellerId, () => block(null, form({})))).toMatchObject({ code: "INVALID" });
  }));

  it("tells nobody that they were blocked themselves", () => undone(async (tx) => {
    const [nora, blocking, paused] = [await seller(tx), await buyer(tx, "Bea Blocks"), await buyer(tx, "Pat Pauses")];
    await as(blocking.userId, () => blockPerson(tx, { blockedId: nora, blockerId: blocking.userId }));
    await tx.buyerProfile.update({ data: { pausedAt: new Date(), status: "PAUSED" }, where: { id: paused.profileId } });
    const [first, second] = [await as(nora, () => block(null, form({ buyerProfileId: blocking.profileId }))), await as(nora, () => block(null, form({ buyerProfileId: paused.profileId })))];
    expect(first).toMatchObject({ code: "NOT_FOUND", ok: false });
    expect(first).toEqual(second);
  }));

  const blockedPeopleOf = (userId: string) => as(userId, () => blockedPeople(userId));
});
