import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, endDeals, lockMyDeal } from "../deals/deals";
import { buyer, home, invite, seller, undone, write } from "../test/database";
import { comparableInvites } from "./compare";

const endsIn = (tx: Tx, inviteId: string, minutes: number) => tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) + make_interval(mins => ${minutes}::integer) WHERE id = ${inviteId}`;

/** One seller and one buyer; `send` invites with a new home. */
async function pair(tx: Tx) {
  const sellerId = await seller(tx);
  const { profileId, userId: buyerId } = await buyer(tx);
  const send = async (facts?: Record<string, unknown>, to = profileId) => invite(tx, { profileId: to, propertyId: await home(tx, sellerId, facts), sellerId });
  const reply = async (inviteId: string) => acceptDeal(tx, await lockMyDeal(tx, buyerId, { inviteId }));
  const ids = async (asked: string[] = []) => (await comparableInvites(buyerId, asked)).map(({ id }) => id);
  return { buyerId, ids, reply, sellerId, send };
}

describe("the homes a buyer can compare", () => {
  it("are the ones they can still have, the most urgent one first and then the liveliest chat", () => undone(async (tx) => {
    const { buyerId, ids, reply, send } = await pair(tx);
    const [later, sooner, quiet, lively, declined, expired] = [await send(), await send(), await send(), await send(), await send(), await send()];
    await endsIn(tx, later.inviteId, 600);
    await endsIn(tx, sooner.inviteId, 60);
    for (const { inviteId } of [quiet, lively]) await reply(inviteId);
    await tx.$executeRaw`UPDATE public."Conversation" SET "lastMessageAt" = timezone('utc', now()) - interval '2 days' WHERE id = ${quiet.conversationId}::uuid`;
    await write(tx, lively.conversationId, buyerId, "See you there");
    await endDeals(tx, { actorId: buyerId, inviteIds: [declined.inviteId], reason: "DECLINED" });
    // Its time is up, and nothing has written that down yet.
    await endsIn(tx, expired.inviteId, -120);

    expect(await ids()).toEqual([sooner.inviteId, later.inviteId, lively.inviteId, quiet.inviteId]);
    expect((await ids([quiet.inviteId, declined.inviteId]))[0]).toBe(quiet.inviteId);
    expect(await ids([declined.inviteId, expired.inviteId, "nothing"])).toHaveLength(4);
  }));

  it("belong to this buyer alone", () => undone(async (tx) => {
    const { ids, sellerId, send } = await pair(tx);
    const other = await buyer(tx, "Omar Haddad");
    const theirs = await send({}, other.profileId);
    expect(await ids([theirs.inviteId])).toEqual([]);
    expect(await comparableInvites(sellerId, [theirs.inviteId])).toEqual([]);
    expect(await comparableInvites(other.userId, [])).toMatchObject([{ id: theirs.inviteId }]);
  }));

  it("come with how they fit and no more of the listing than the comparison shows", () => undone(async (tx) => {
    const { buyerId, reply, send } = await pair(tx);
    const [waiting, talking] = [await send({ description: "The garden gets the morning sun.", price: 1_300_000 }), await send()];
    await reply(talking.inviteId);
    const [first, second] = await comparableInvites(buyerId, []);
    expect(first).toMatchObject({ chat: null, home: { at: null, description: null, price: 1_300_000 }, id: waiting.inviteId, person: { name: "Nora E." }, state: { kind: "waiting" } });
    expect(first!.fit.find(({ key }) => key === "budget")).toMatchObject({ by: 100_000, result: "misses" });
    expect(second).toMatchObject({ chat: talking.conversationId, id: talking.inviteId, state: { kind: "open" } });
  }));
});
