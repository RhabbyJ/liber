import { afterEach, describe, expect, it, vi } from "vitest";
import type { Asked, Part } from "../../lib/invite-list";
import type { Tx } from "../core/db";
import { acceptDeal, endDeals, lockMyDeal } from "../deals/deals";
import { buyer, home, invite, person, seller, undone, write } from "../test/database";
import { inviteList, STEP, waitingInvites, type InviteList } from "./lists";

afterEach(() => { vi.unstubAllEnvs(); });

type Role = "BUYER" | "SELLER";
const list = (viewerId: string, role: Role, show?: Part, more: Partial<Asked> = {}) => inviteList(viewerId, role, { show, steps: 1, ...more });
const ids = ({ rows }: Pick<InviteList, "rows">) => rows.map(({ id }) => id);
/** What stands in each part. */
const all = async (viewerId: string, role: Role) => ({
  open: ids(await list(viewerId, role, "open")), past: ids(await list(viewerId, role, "past")), waiting: ids(await list(viewerId, role, "waiting")),
});
const none = { open: [], past: [], waiting: [] };
const reply = async (tx: Tx, buyerId: string, inviteId: string) => acceptDeal(tx, await lockMyDeal(tx, buyerId, { inviteId }));
const endsIn = (tx: Tx, inviteId: string, minutes: number) => tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) + make_interval(mins => ${minutes}::integer) WHERE id = ${inviteId}`;
const pause = (tx: Tx, propertyId: string) => tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: propertyId } });

/** One seller and one buyer; `send` invites with a new home and returns the ids. */
async function pair(tx: Tx) {
  const sellerId = await seller(tx);
  const { profileId, userId: buyerId } = await buyer(tx);
  const send = async (facts?: Record<string, unknown>) => {
    const propertyId = await home(tx, sellerId, facts);
    return { propertyId, ...await invite(tx, { profileId, propertyId, sellerId }) };
  };
  return { buyerId, profileId, sellerId, send };
}

describe("a list of invites", () => {
  it("puts the most urgent one first, then the liveliest chat, then the latest ending", () => undone(async (tx) => {
    const { buyerId, sellerId, send } = await pair(tx);
    const [later, sooner, quiet, lively, declined, expired] = [await send(), await send(), await send(), await send(), await send(), await send()];
    await endsIn(tx, later.inviteId, 600);
    await endsIn(tx, sooner.inviteId, 60);
    for (const { inviteId } of [quiet, lively]) await reply(tx, buyerId, inviteId);
    await tx.$executeRaw`UPDATE public."Conversation" SET "lastMessageAt" = timezone('utc', now()) - interval '2 days' WHERE id = ${quiet.conversationId}::uuid`;
    await write(tx, lively.conversationId, buyerId, "See you there");
    await endDeals(tx, { actorId: buyerId, inviteIds: [declined.inviteId], reason: "DECLINED" });
    // Its time is up. It counts as over before anything has written that down.
    await endsIn(tx, expired.inviteId, -120);

    const expected = { open: [lively.inviteId, quiet.inviteId], past: [declined.inviteId, expired.inviteId], waiting: [sooner.inviteId, later.inviteId] };
    expect(await all(buyerId, "BUYER")).toEqual(expected);
    expect(await all(sellerId, "SELLER")).toEqual(expected);
    expect((await list(buyerId, "BUYER", "past")).rows[1]!.state).toMatchObject({ kind: "ended", reason: "EXPIRED" });
    expect(await list(buyerId, "BUYER", "waiting")).toMatchObject({ counts: { open: 2, past: 2, waiting: 2 }, rows: [{ message: "Hello.", person: { name: "Nora E." }, seen: false }, {}] });
    expect((await list(sellerId, "SELLER", "open")).rows[0]).toMatchObject({ chat: { last: { text: "See you there", you: false }, unread: expect.any(Number) }, person: { name: "Maya R." } });
    expect(await waitingInvites(buyerId)).toBe(2);
  }));

  it("keeps an unanswered invite with the waiting ones while a review pauses it, after those whose time runs", () => undone(async (tx) => {
    const { buyerId, sellerId, send } = await pair(tx);
    const [paused, running, answered] = [await send(), await send(), await send()];
    await endsIn(tx, paused.inviteId, 60);
    await reply(tx, buyerId, answered.inviteId);
    for (const { propertyId } of [paused, answered]) await pause(tx, propertyId);
    for (const [viewerId, role] of [[buyerId, "BUYER"], [sellerId, "SELLER"]] as const) {
      expect(await all(viewerId, role)).toEqual({ ...none, open: [answered.inviteId], waiting: [running.inviteId, paused.inviteId] });
    }
    expect((await list(buyerId, "BUYER", "waiting")).rows[1]!.state).toEqual({ kind: "hold" });
    expect((await list(sellerId, "SELLER", "waiting")).rows[1]!.state).toEqual({ cause: "home", kind: "hold" });
    // Nothing the buyer could do about it now.
    expect(await waitingInvites(buyerId)).toBe(1);

    // Somebody's sent invites are not among the ones they received, and strangers have none.
    expect(await all(sellerId, "BUYER")).toEqual(none);
    expect(await all(await person(tx, ["BUYER", "SELLER"]), "SELLER")).toEqual(none);
  }));

  it("begins where something waits for the person who opens it", () => undone(async (tx) => {
    const { buyerId, sellerId, send } = await pair(tx);
    const starts = async () => ({ buyer: (await list(buyerId, "BUYER")).part, seller: (await list(sellerId, "SELLER")).part });
    expect(await starts()).toEqual({ buyer: "waiting", seller: "waiting" });
    const [over, talk] = [await send(), await send()];
    await endDeals(tx, { actorId: buyerId, inviteIds: [over.inviteId], reason: "DECLINED" });
    expect(await starts()).toEqual({ buyer: "waiting", seller: "waiting" });

    // The buyer's reply waits for the seller. Once the seller has answered, there is nothing to do but wait.
    await reply(tx, buyerId, talk.inviteId);
    await write(tx, talk.conversationId, buyerId, "Is it still free?");
    await send();
    expect(await starts()).toEqual({ buyer: "waiting", seller: "open" });
    const { seq } = await write(tx, talk.conversationId, sellerId, "Yes");
    await tx.conversationParticipant.updateMany({ data: { lastReadSeq: seq }, where: { conversationId: talk.conversationId, userId: sellerId } });
    expect(await starts()).toEqual({ buyer: "waiting", seller: "waiting" });

    await endDeals(tx, { actorId: sellerId, inviteIds: ids(await list(sellerId, "SELLER", "waiting")), reason: "WITHDRAWN" });
    expect(await starts()).toEqual({ buyer: "open", seller: "open" });
    await endDeals(tx, { actorId: sellerId, inviteIds: [talk.inviteId], reason: "CLOSED_BY_SELLER" });
    expect(await starts()).toEqual({ buyer: "past", seller: "past" });
    // Whoever asks for a part gets that one, also when it is empty.
    expect(await list(buyerId, "BUYER", "waiting")).toMatchObject({ counts: { open: 0, past: 3, waiting: 0 }, part: "waiting", rows: [] });
  }));

  it("says how each home compares with the buyer's wishes, to the buyer and while it still matters", () => undone(async (tx) => {
    const { buyerId, sellerId, send } = await pair(tx);
    const [fits, dear] = [await send(), await send({ price: 1_900_000 })];
    await endsIn(tx, fits.inviteId, 60);
    const results = ({ rows }: InviteList) => rows.map(({ fit }) => Object.fromEntries(fit.map(({ key, result }) => [key, result])));
    expect(results(await list(buyerId, "BUYER", "waiting"))).toMatchObject([{ budget: "fits", type: "fits" }, { budget: "misses", type: "fits" }]);
    expect(results(await list(sellerId, "SELLER", "waiting"))).toEqual([{}, {}]);
    await endDeals(tx, { actorId: buyerId, inviteIds: [dear.inviteId], reason: "DECLINED" });
    expect(results(await list(buyerId, "BUYER", "past"))).toEqual([{}]);
  }));

  it("leads to no chat while messaging is switched off", () => undone(async (tx) => {
    const { buyerId, sellerId, send } = await pair(tx);
    const open = await send();
    await reply(tx, buyerId, open.inviteId);
    const waiting = await send();
    expect((await list(buyerId, "BUYER", "open")).rows).toMatchObject([{ chat: { id: open.conversationId }, chats: true }]);
    expect((await list(buyerId, "BUYER", "waiting")).rows).toMatchObject([{ chat: null, chats: true }]);

    vi.stubEnv("LIBER_MESSAGING_V1_ENABLED", "false");
    for (const [viewerId, role] of [[buyerId, "BUYER"], [sellerId, "SELLER"]] as const) {
      expect((await list(viewerId, role, "open")).rows).toMatchObject([{ chat: null, chats: false, id: open.inviteId }]);
      expect((await list(viewerId, role, "waiting")).rows).toMatchObject([{ chats: false, id: waiting.inviteId }]);
    }
  }));

  it("comes in steps, says how many there are, and can be about one home only", () => undone(async (tx) => {
    const { buyerId, sellerId, send } = await pair(tx);
    const sent = [];
    for (let count = 0; count < STEP + 2; count += 1) sent.push(await send());
    await endDeals(tx, { actorId: sellerId, inviteIds: sent.map(({ inviteId }) => inviteId), reason: "WITHDRAWN" });
    const [first, second] = [await list(buyerId, "BUYER", "past"), await list(buyerId, "BUYER", "past", { steps: 2 })];
    expect([first.rows.length, second.rows.length, first.counts.past]).toEqual([STEP, STEP + 2, STEP + 2]);
    expect(ids(second).slice(0, STEP)).toEqual(ids(first));

    const [{ inviteId, propertyId }] = sent as [typeof sent[number]];
    expect(await list(sellerId, "SELLER", undefined, { homeId: propertyId })).toMatchObject({ counts: { open: 0, past: 1, waiting: 0 }, part: "past", rows: [{ id: inviteId }] });
  }));
});
