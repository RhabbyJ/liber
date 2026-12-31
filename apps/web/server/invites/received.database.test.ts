import { INVITE_REMINDER } from "@liber/validators";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, endDeals, lockMyDeal } from "../deals/deals";
import { as, form, person, refusal, undone, waitingDeal } from "../test/database";
import { remindInvite, seeInvite } from "./actions";
import { inviteList } from "./lists";
import { receivedInvite } from "./received";

afterEach(() => { vi.unstubAllEnvs(); });

const reply = async (tx: Tx, buyerId: string, inviteId: string) => acceptDeal(tx, await lockMyDeal(tx, buyerId, { inviteId }));
const sentAgo = (tx: Tx, inviteId: string, hours: number) => tx.$executeRaw`UPDATE public."Invite" SET "sentAt" = timezone('utc', now()) - make_interval(hours => ${hours}::integer) WHERE id = ${inviteId}`;

describe("an invite as the buyer sees it", () => {
  it("is found by nobody else", () => undone(async (tx) => {
    const { inviteId, sellerId } = await waitingDeal(tx);
    const stranger = await person(tx, ["BUYER"]);
    for (const [who, id] of [[stranger, inviteId], [sellerId, inviteId], [stranger, "nothing"]] as const) {
      expect(await refusal(tx, () => receivedInvite(who, id))).toMatchObject({ code: "NOT_FOUND" });
    }
  }));

  it("shows the home, the fit and the words, but no account of anybody", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await waitingDeal(tx);
    const found = await receivedInvite(buyerId, inviteId);
    expect(found).toMatchObject({ chat: null, conversationId, full: true, home: { price: 1_100_000 }, message: "Hello.", replied: false, seller: { name: "Nora E." }, state: { kind: "waiting" }, unseen: 1 });
    expect(found.fit.map(({ key, result }) => `${key} ${result}`)).toEqual(expect.arrayContaining(["budget fits", "type fits"]));
    const text = JSON.stringify(found);
    for (const secret of [sellerId, buyerId, "@test.invalid", "Ellison"]) expect(text).not.toContain(secret);

    await as(buyerId, () => seeInvite(null, form({ inviteId, seq: 1 })));
    expect((await receivedInvite(buyerId, inviteId)).unseen).toBeNull();
    await reply(tx, buyerId, inviteId);
    expect(await receivedInvite(buyerId, inviteId)).toMatchObject({ chat: { id: conversationId }, replied: true, state: { kind: "open" }, unseen: null });
  }));

  it("never shows words that LiberDoor removed, on the page or in a list", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await waitingDeal(tx);
    await sentAgo(tx, inviteId, 25);
    expect(await as(sellerId, () => remindInvite(null, form({ inviteId })))).toMatchObject({ ok: true });
    expect((await receivedInvite(buyerId, inviteId)).reminder).toMatchObject({ text: INVITE_REMINDER.text });
    await tx.message.updateMany({ data: { moderationStatus: "REDACTED" }, where: { conversationId } });
    const [removed, page] = ["This message was removed by LiberDoor.", await receivedInvite(buyerId, inviteId)];
    expect(page).toMatchObject({ message: removed, reminder: { text: removed } });
    const lists = [await inviteList(buyerId, "BUYER", { steps: 1 }), await inviteList(sellerId, "SELLER", { steps: 1 })];
    expect(lists.map(({ rows }) => rows[0]!.message)).toEqual([removed, removed]);
    for (const words of ["Hello.", INVITE_REMINDER.text]) expect(JSON.stringify([page, lists])).not.toContain(words);
  }));

  it("leads to no chat while messaging is switched off", () => undone(async (tx) => {
    const { buyerId, inviteId, sellerId } = await waitingDeal(tx);
    vi.stubEnv("LIBER_MESSAGING_V1_ENABLED", "false");
    expect(await receivedInvite(buyerId, inviteId)).toMatchObject({ chat: null, chats: false, message: expect.any(String) });
    await endDeals(tx, { actorId: sellerId, inviteIds: [inviteId], reason: "WITHDRAWN" });
    expect(await receivedInvite(buyerId, inviteId)).toMatchObject({ chats: false, state: { reason: "WITHDRAWN" } });
  }));
});
