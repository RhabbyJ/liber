import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { blockPerson, unblockPerson } from "../deals/deals";
import { buyer, home, invite, person, seller, undone, waitingDeal } from "../test/database";
import { sessionUser } from "../test/people";
import { buyersOpenTo } from "./access";

/** What this person may open: true when the buyer is also listed, false when not, undefined when there is nothing for them. */
async function opens(tx: Tx, viewerId: string, profileId: string) {
  const viewer = await sessionUser(tx, viewerId);
  return viewer ? (await buyersOpenTo(viewer, [profileId])).get(profileId)?.listed : undefined;
}

describe("who may open a buyer", () => {
  it("approved sellers and admins, and nobody else", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const approved = await seller(tx);
    expect(await opens(tx, approved, profileId)).toBe(true);
    expect(await opens(tx, await person(tx, ["ADMIN"]), profileId)).toBe(true);
    expect(await opens(tx, await person(tx, ["BUYER"]), profileId)).toBeUndefined();
    expect(await opens(tx, userId, profileId)).toBeUndefined();

    for (const status of ["PENDING", "REJECTED", "SUSPENDED"] as const) {
      await tx.sellerAccess.update({ data: { status }, where: { userId: approved } });
      expect([status, await opens(tx, approved, profileId)]).toEqual([status, undefined]);
    }
  }));

  it("not their own profile, also as an admin", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    await tx.user.update({ data: { roles: ["ADMIN", "BUYER", "SELLER"] }, where: { id: userId } });
    expect(await opens(tx, userId, profileId)).toBeUndefined();
  }));

  it("not somebody who is a draft, hidden by a review or suspended, even while a deal is open", () => undone(async (tx) => {
    const { buyerId, profileId, sellerId } = await waitingDeal(tx);
    expect(await opens(tx, sellerId, profileId)).toBe(true);

    await tx.buyerProfile.update({ data: { hiddenAt: new Date() }, where: { id: profileId } });
    expect(await opens(tx, sellerId, profileId)).toBeUndefined();
    await tx.buyerProfile.update({ data: { hiddenAt: null }, where: { id: profileId } });
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id: buyerId } });
    expect(await opens(tx, sellerId, profileId)).toBeUndefined();

    const draft = await buyer(tx, "Dana Draft", { publishedAt: null, status: "DRAFT" });
    expect(await opens(tx, sellerId, draft.profileId)).toBeUndefined();
  }));

  it("a block hides both from each other, whoever made it, also from an admin", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const other = await seller(tx);
    const both = await person(tx, ["ADMIN"]);
    for (const [blockerId, blockedId, viewerId] of [[userId, other, other], [other, userId, other], [userId, both, both]] as const) {
      await blockPerson(tx, { blockedId, blockerId });
      expect(await opens(tx, viewerId, profileId)).toBeUndefined();
      await unblockPerson(tx, { blockedId, blockerId });
      expect(await opens(tx, viewerId, profileId)).toBe(true);
    }
  }));

  it("somebody who paused stays readable for the sellers they are dealing with, until that is over", () => undone(async (tx) => {
    const { inviteId, profileId, sellerId } = await waitingDeal(tx);
    const stranger = await seller(tx, "Omar Other");
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    expect(await opens(tx, sellerId, profileId)).toBe(false);
    expect(await opens(tx, stranger, profileId)).toBeUndefined();

    await tx.invite.update({ data: { endReason: "DECLINED", endedAt: new Date() }, where: { id: inviteId } });
    expect(await opens(tx, sellerId, profileId)).toBeUndefined();
  }));

  it("an invite that ran out no longer counts as dealing with them", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const { profileId } = await buyer(tx);
    await invite(tx, { hours: 1, profileId, propertyId: await home(tx, sellerId), sellerId });
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    expect(await opens(tx, sellerId, profileId)).toBe(false);
    await tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 minute' WHERE "sellerId" = ${sellerId}::uuid`;
    expect(await opens(tx, sellerId, profileId)).toBeUndefined();
  }));

  it("an id that never existed is missing like all the others", () => undone(async (tx) => {
    expect(await opens(tx, await seller(tx), "never-existed")).toBeUndefined();
  }));
});
