import { describe, expect, it } from "vitest";
import type { Part } from "../../lib/invite-list";
import type { Tx } from "../core/db";
import { blockPerson, endDeals, unblockPerson } from "../deals/deals";
import { buyer, home, invite, seller, sessionUser, undone } from "../test/database";
import { nextStepOf, sentInvites } from "./sent";

/** One seller and one buyer; `send` invites with a new home and returns the ids. */
async function pair(tx: Tx) {
  const sellerId = await seller(tx);
  const { profileId, userId: buyerId } = await buyer(tx);
  const send = async () => {
    const propertyId = await home(tx, sellerId);
    return { propertyId, ...await invite(tx, { profileId, propertyId, sellerId }) };
  };
  const list = async (show: Part, homeId?: string) => sentInvites((await sessionUser(tx, sellerId))!, { homeId, show, steps: 1 });
  /** What each invite that is over offers. */
  const next = async () => Object.fromEntries((await list("past")).rows.map(({ id, next }) => [id, next]));
  return { buyerId, list, next, profileId, sellerId, send };
}
const runOut = (tx: Tx, id: string) => tx.$executeRaw`
  UPDATE public."Invite" SET "sentAt" = timezone('utc', now()) - interval '100 hours', "expiresAt" = timezone('utc', now()) - interval '1 hour' WHERE id = ${id}`;

describe("a seller's sent invites", () => {
  it("offer the same home after silence, another one after a no, and only once", () => undone(async (tx) => {
    const { buyerId, list, next, profileId, sellerId, send } = await pair(tx);
    const expired = await send();
    await runOut(tx, expired.inviteId);
    expect(await next()).toEqual({ [expired.inviteId]: "AGAIN" });

    // Turned down: that home is not offered again, and there is another one.
    const declined = await send();
    await endDeals(tx, { actorId: buyerId, inviteIds: [declined.inviteId], reason: "DECLINED" });
    expect(await next()).toEqual({ [declined.inviteId]: "OTHER_HOME", [expired.inviteId]: "AGAIN" });

    // Invited again meanwhile: the earlier invite for that home offers nothing any more, and no home is left to suggest.
    const again = await invite(tx, { profileId, propertyId: expired.propertyId, sellerId });
    expect(await next()).toEqual({ [declined.inviteId]: null, [expired.inviteId]: null });
    expect((await list("waiting")).rows).toMatchObject([{ id: again.inviteId, open: true, reminder: { at: expect.any(String) } }]);
  }));

  it("can be about one home, and offer the homes that were ever offered", () => undone(async (tx) => {
    const { list, send } = await pair(tx);
    const [one, other] = [await send(), await send()];
    const about = await list("waiting", one.propertyId);
    expect(about).toMatchObject({ counts: { waiting: 1 }, homeId: one.propertyId, rows: [{ id: one.inviteId }] });
    expect(about.homes.map(({ id }) => id).sort()).toEqual([one.propertyId, other.propertyId].sort());
    // Somebody else's home, or none at all, is as good as no choice.
    expect(await list("waiting", "nothing")).toMatchObject({ counts: { waiting: 2 }, homeId: null });
  }));

  it("take a block for the no it looks like, also after it was taken back", () => undone(async (tx) => {
    const { buyerId, next, send, sellerId } = await pair(tx);
    const [blocked, other] = [await send(), await send()];
    await endDeals(tx, { actorId: sellerId, inviteIds: [other.inviteId], reason: "WITHDRAWN" });
    await blockPerson(tx, { blockedId: sellerId, blockerId: buyerId });
    expect(await next()).toEqual({ [blocked.inviteId]: null, [other.inviteId]: null });
    await unblockPerson(tx, { blockedId: sellerId, blockerId: buyerId });
    expect(await next()).toMatchObject({ [blocked.inviteId]: null, [other.inviteId]: "AGAIN" });
  }));

  it("offer nothing for a buyer who left, and say the same when they blocked the seller", () => undone(async (tx) => {
    const { buyerId, list, profileId, sellerId, send } = await pair(tx);
    const { inviteId } = await send();
    await endDeals(tx, { actorId: sellerId, inviteIds: [inviteId], reason: "WITHDRAWN" });
    const row = async () => (await list("past")).rows[0];
    expect(await row()).toMatchObject({ next: "AGAIN", open: true });

    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    const paused = await row();
    expect(paused).toMatchObject({ next: null, open: false });
    await tx.buyerProfile.update({ data: { status: "ACTIVE" }, where: { id: profileId } });
    await blockPerson(tx, { blockedId: sellerId, blockerId: buyerId });
    expect(await row()).toEqual(paused);
  }));

  it("say the same in the chat, and there only to the seller who sent it", () => undone(async (tx) => {
    const { buyerId, profileId, sellerId, send } = await pair(tx);
    const [first, second] = [await send(), await send()];
    const step = async (id: string, who = sellerId) => nextStepOf((await sessionUser(tx, who))!, id);
    expect(await step(second.inviteId)).toBeNull();
    await endDeals(tx, { actorId: sellerId, inviteIds: [first.inviteId], reason: "WITHDRAWN" });
    await endDeals(tx, { actorId: buyerId, inviteIds: [second.inviteId], reason: "DECLINED" });
    expect([await step(first.inviteId), await step(second.inviteId)]).toEqual(["AGAIN", "OTHER_HOME"]);
    expect(await step(first.inviteId, await seller(tx, "Other Seller"))).toBeNull();
    expect(await step("nothing")).toBeNull();
    await tx.buyerProfile.update({ data: { status: "PAUSED" }, where: { id: profileId } });
    expect(await step(first.inviteId)).toBeNull();
  }));
});
