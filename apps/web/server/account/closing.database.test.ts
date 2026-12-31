import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { inDays, person, sessionUser, undone, waitingDeal } from "../test/database";
import { whatCloses } from "./closing";

const ending = async (tx: Tx, id: string) => whatCloses((await sessionUser(tx, id))!);

describe("what somebody reads before they close their account", () => {
  it("names what ends, on both sides", () => undone(async (tx) => {
    const { buyerId, profileId, sellerId } = await waitingDeal(tx);
    expect(await ending(tx, buyerId)).toEqual({ hasDeals: true, hasProfile: true, homes: 0, plan: null });
    expect(await ending(tx, sellerId)).toEqual({ hasDeals: true, hasProfile: false, homes: 1, plan: null });

    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    await tx.sellerSubscription.create({ data: { createdAt: new Date(), customerId: "cus_closing", id: "sub_closing", isLive: false, plan: "PLUS", readAt: new Date(), renews: true, status: "ACTIVE", until: new Date(inDays(20)), userId: sellerId } });
    expect(await ending(tx, buyerId)).toMatchObject({ hasProfile: false });
    expect(await ending(tx, sellerId)).toMatchObject({ plan: "Plus" });
  }));

  it("names nothing that nobody has", () => undone(async (tx) => {
    expect(await ending(tx, await person(tx, ["BUYER", "SELLER"]))).toEqual({ hasDeals: false, hasProfile: false, homes: 0, plan: null });
  }));
});
