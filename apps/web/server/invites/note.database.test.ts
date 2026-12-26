import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { POST } from "../../app/buyer/invites/[inviteId]/note/route";
import type { Tx } from "../core/db";
import { endDeals } from "../deals/deals";
import { browserOf } from "../messaging/routes.test-helper";
import { as, person, sessionUser, undone, waitingDeal } from "../test/database";
import { comparableInvites } from "./compare";
import { receivedInvite } from "./received";
import { sentInvites } from "./sent";

const WORDS = "Noisy street, good light.";

async function write(userId: string, inviteId: string, note: unknown, over: string[] = [""]) {
  const headers = { "Content-Type": "application/json", host: "localhost:3004", origin: "http://localhost:3004", "sec-fetch-site": "same-origin" };
  const request = new NextRequest("http://localhost:3004/buyer/invites/x/note", { body: JSON.stringify({ note, over }), headers, method: "POST" });
  const response = await as(userId, () => POST(request, { params: Promise.resolve({ inviteId }) }));
  return { json: await response.json(), status: response.status };
}
const sent = async (tx: Tx, sellerId: string, show: "open" | "past" | "waiting") => sentInvites((await sessionUser(tx, sellerId))!, { show, steps: 1 });

describe("a buyer's note about a home", () => {
  it("is there again on its page and beside other homes, also after the end", () => undone(async (tx) => {
    const { buyerId, inviteId } = await waitingDeal(tx);
    expect(await write(buyerId, inviteId, WORDS)).toEqual({ json: { note: WORDS }, status: 200 });
    expect((await receivedInvite(buyerId, inviteId)).note).toBe(WORDS);
    expect(await comparableInvites(buyerId, [])).toMatchObject([{ note: WORDS }]);
    await endDeals(tx, { actorId: buyerId, inviteIds: [inviteId], reason: "DECLINED" });
    expect(await write(buyerId, inviteId, null, [WORDS])).toMatchObject({ status: 200 });
    expect((await receivedInvite(buyerId, inviteId)).note).toBe("");
  }));

  it("one written on another device in the meantime stays, and comes back as the answer", () => undone(async (tx) => {
    const { buyerId, inviteId } = await waitingDeal(tx);
    await write(buyerId, inviteId, WORDS);
    expect(await write(buyerId, inviteId, "Something else")).toEqual({ json: { note: WORDS }, status: 200 });
    expect((await write(buyerId, inviteId, "x".repeat(501), [WORDS])).status).toBe(400);
  }));

  it("belongs to the buyer: a stranger and the seller are told that there is nothing, and the seller never gets the words", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await waitingDeal(tx);
    await write(buyerId, inviteId, WORDS);
    await tx.user.update({ data: { roles: ["BUYER", "SELLER"] }, where: { id: sellerId } });
    for (const who of [await person(tx, ["BUYER"]), sellerId]) expect((await write(who, inviteId, "Mine", ["", WORDS])).status).toBe(404);
    expect((await receivedInvite(buyerId, inviteId)).note).toBe(WORDS);
    const seller = browserOf(sellerId);
    const all = JSON.stringify([await sent(tx, sellerId, "waiting"), await seller.open(conversationId), await seller.list("")]);
    expect(all).toContain(inviteId);
    expect(all).not.toMatch(/noisy|buyerNote/i);
  }));
});
