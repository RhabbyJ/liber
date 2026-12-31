import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { dealState, endDeals, findMyDeal } from "../deals/deals";
import { homeStatuses } from "../homes/status";
import { homeTalks } from "../homes/talks";
import { nextForBuyer } from "../invites/next";
import { person, refusal, sessionUser, undone } from "../test/database";
import { endLetter } from "./answer";
import { linesIn, noticesOf, otherHome, rival, seen, sentLetter, submit } from "./letters.test-helper";
import { sayOutcome } from "./outcome";
import { readExchange } from "./read";
import { saveSeller } from "./seller";

async function agreed(tx: Tx) {
  const deal = await sentLetter(tx);
  await endLetter(deal.sellerId, "agree", await seen(tx, deal.letterId));
  return deal;
}
type Said = Parameters<typeof sayOutcome>[1];
const say = async (tx: Tx, userId: string, letterId: string, word: Said["say"], was: Said["was"]) => sayOutcome((await sessionUser(tx, userId))!, { letterId, say: word, was });
const stateFor = async (userId: string, letterId: string) => (await readExchange(userId, letterId)).state;

describe("what became of the terms both agreed on", () => {
  it("is said by either of the two, told to the other, and can be taken back step by step", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, sellerId } = await agreed(tx);
    expect(await say(tx, buyerId, letterId, "CONTRACT", "aligned")).toEqual({ isAway: false, state: "contract", who: "Nora E." });
    expect([await stateFor(buyerId, letterId), await stateFor(sellerId, letterId)]).toEqual(["contract", "contract"]);
    expect((await noticesOf(tx, sellerId)).join()).toMatch(/contract/i);
    expect((await readExchange(sellerId, letterId)).outcome).toMatchObject({ by: "them", contractAt: expect.any(String), saleClosedAt: null });
    // The same press once more, or both of them in the same moment, says it once.
    expect(await say(tx, buyerId, letterId, "CONTRACT", "aligned")).toMatchObject({ state: "contract" });
    expect(await say(tx, sellerId, letterId, "CONTRACT", "aligned")).toMatchObject({ state: "contract" });

    expect(await say(tx, sellerId, letterId, "FELL_THROUGH", "contract")).toMatchObject({ state: "fell" });
    // Whoever is out of it stays out until they say otherwise.
    expect(await refusal(tx, () => say(tx, buyerId, letterId, "TAKE_BACK", "fell"))).toMatchObject({ message: "Nothing was changed. Only Nora can take that back. You can write in the chat." });
    expect(await say(tx, sellerId, letterId, "TAKE_BACK", "fell")).toMatchObject({ state: "contract" });
    expect(await say(tx, sellerId, letterId, "TAKE_BACK", "contract")).toMatchObject({ state: "aligned" });
    expect((await linesIn(tx, conversationId)).slice(2)).toEqual(["LOI_CONTRACT", "LOI_FELL_THROUGH", "LOI_CORRECTED_OUTCOME", "LOI_CORRECTED_OUTCOME"]);
    expect(await refusal(tx, () => say(tx, buyerId, letterId, "TAKE_BACK", "aligned"))).toMatchObject({ code: "NOT_FOUND" });
  }));

  it("is read before somebody answers to what no longer stands there", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await agreed(tx);
    await say(tx, sellerId, letterId, "FELL_THROUGH", "aligned");
    expect(await refusal(tx, () => say(tx, buyerId, letterId, "CONTRACT", "aligned"))).toMatchObject({ message: "Nothing was changed. Nora just changed this. Here is how it stands now." });
    expect(await stateFor(buyerId, letterId)).toBe("fell");
  }));

  it("is nobody else's to say, and nothing before both agree", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    for (const userId of [buyerId, sellerId]) expect(await refusal(tx, () => say(tx, userId, letterId, "CONTRACT", "aligned"))).toMatchObject({ code: "NOT_FOUND" });
    await endLetter(sellerId, "agree", await seen(tx, letterId));
    const stranger = await person(tx, ["ADMIN", "BUYER", "SELLER"]);
    expect(await refusal(tx, () => say(tx, stranger, letterId, "SALE_CLOSED", "aligned"))).toMatchObject({ code: "NOT_FOUND" });
  }));

  it("lets the buyer begin again when it fell through, with the chat still open", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await agreed(tx);
    await say(tx, sellerId, letterId, "FELL_THROUGH", "aligned");
    const [forBuyer, forSeller] = [await readExchange(buyerId, letterId), await readExchange(sellerId, letterId)];
    expect([forBuyer.writing?.base?.price, forSeller.writing]).toEqual([110_000_000, null]);
    const next = await submit(tx, buyerId, letterId, { closingDays: 45 });
    expect(await stateFor(sellerId, next.letterId)).toBe("mine");
    // What fell through belongs to the letter before.
    expect(await refusal(tx, () => say(tx, sellerId, letterId, "TAKE_BACK", "fell"))).toMatchObject({ message: expect.stringMatching(/^Nothing was changed/) });
  }));
});

describe("a sale that has closed", () => {
  it("changes nothing of the seller's when the buyer says so", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, propertyId, sellerId } = await agreed(tx);
    expect(await say(tx, buyerId, letterId, "SALE_CLOSED", "aligned")).toEqual({ isAway: false, state: "sold", who: "Nora E." });
    expect(await homeStatuses(sellerId, [propertyId])).not.toMatchObject(new Map([[propertyId, { kind: "ARCHIVED" }]]));
    expect((await homeTalks(sellerId)).get(propertyId)?.agreed).toEqual([{ href: `/negotiations/${letterId}`, name: "Maya", state: "sold" }]);
    expect(await findMyDeal(tx, sellerId, { conversationId })).toMatchObject({ phase: "OPEN" });
  }));

  it.each(["archives the home", "sells it to somebody else"])("gives a buyer who alone says so nothing once the seller %s", (how) => undone(async (tx) => {
    const deal = await agreed(tx);
    const { buyerId, conversationId, letterId, propertyId, sellerId } = deal;
    await say(tx, buyerId, letterId, "SALE_CLOSED", "aligned");
    // Nor can the seller put their name under it by saying something else.
    expect(await refusal(tx, () => say(tx, sellerId, letterId, "CONTRACT", "sold"))).toMatchObject({ code: "NOT_FOUND" });
    if (how === "archives the home") {
      await endDeals(tx, { actorId: sellerId, inviteIds: [deal.inviteId], reason: "HOME_ARCHIVED" });
      await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: propertyId } });
    } else {
      const other = await rival(tx, deal, "Omar Haddad");
      await endLetter(sellerId, "agree", await seen(tx, other.letterId));
      await say(tx, sellerId, other.letterId, "SALE_CLOSED", "aligned");
      expect(await findMyDeal(tx, other.buyerId, { conversationId: other.conversationId })).toMatchObject({ bought: true, homeShown: true });
    }
    expect(await findMyDeal(tx, buyerId, { conversationId })).toMatchObject({ bought: false, homeShown: false });
    expect((await readExchange(buyerId, letterId)).deal).toMatchObject({ kind: "ended", reason: "HOME_GONE" });
    expect(await tx.notification.count({ where: { type: "HOME_GONE", userId: buyerId } })).toBe(1);
  }));

  it("puts the home away as sold when the seller says so, ends every chat about it, and leaves the buyer what is theirs", () => undone(async (tx) => {
    const deal = await agreed(tx);
    const { buyerId, conversationId, letterId, propertyId, sellerId } = deal;
    const other = await rival(tx, deal, "Omar Haddad");
    await saveSeller(sellerId, letterId, { email: "nora@example.com", name: "Nora Evans", phone: "" });
    await say(tx, buyerId, letterId, "SALE_CLOSED", "aligned");
    expect(await say(tx, sellerId, letterId, "SALE_CLOSED", "sold")).toMatchObject({ isAway: true, state: "sold" });

    expect((await homeStatuses(sellerId, [propertyId])).get(propertyId)).toEqual({ deletable: false, kind: "ARCHIVED", sold: true });
    // The seller reads what ended the other chats. The other buyer reads that the home is gone, and nothing about a sale.
    expect(dealState((await findMyDeal(tx, sellerId, { conversationId: other.conversationId }))!)).toMatchObject({ reason: "HOME_SOLD_BY_YOU" });
    expect(await findMyDeal(tx, other.buyerId, { conversationId: other.conversationId })).toMatchObject({ bought: false, homeShown: false, phase: "ENDED" });
    expect((await readExchange(other.buyerId, other.letterId)).deal).toMatchObject({ kind: "ended", reason: "HOME_GONE" });
    expect((await noticesOf(tx, other.buyerId)).join()).not.toMatch(/sold|sale/i);
    // The one who bought it still sees the home, the letter and who sold it.
    const theirs = await readExchange(buyerId, letterId);
    expect(theirs).toMatchObject({ deal: { kind: "ended", reason: "SOLD" }, seller: { name: "Nora Evans" }, state: "sold" });
    expect(await findMyDeal(tx, buyerId, { conversationId })).toMatchObject({ bought: true, homeShown: true });
    expect(theirs.home.address).not.toBeNull();
    // It is over for good, and pressing once more says so without a refusal.
    expect(await say(tx, sellerId, letterId, "SALE_CLOSED", "sold")).toMatchObject({ isAway: true });
    expect(await refusal(tx, () => say(tx, buyerId, letterId, "TAKE_BACK", "sold"))).toMatchObject({ code: "DEAL_CLOSED" });
  }));

  it("is not said by bringing the home back and archiving it once more", () => undone(async (tx) => {
    const { letterId, propertyId, sellerId } = await agreed(tx);
    await say(tx, sellerId, letterId, "SALE_CLOSED", "aligned");
    await tx.sellerProperty.update({ data: { archivedAt: new Date(Date.now() + 60_000) }, where: { id: propertyId } });
    expect((await homeStatuses(sellerId, [propertyId])).get(propertyId)).toMatchObject({ kind: "ARCHIVED", sold: false });
  }));
});

describe("whoever has agreed", () => {
  it("is reminded of a contract before they agree with somebody else", () => undone(async (tx) => {
    const deal = await agreed(tx);
    const other = await rival(tx, deal, "Omar Haddad");
    const reads = async () => { const { agreedWith, contractWith } = await readExchange(deal.sellerId, other.letterId); return [agreedWith, contractWith]; };
    expect(await reads()).toEqual([["Maya"], []]);
    await say(tx, deal.buyerId, deal.letterId, "CONTRACT", "aligned");
    expect(await reads()).toEqual([["Maya"], ["Maya"]]);
    expect(await readExchange(other.buyerId, other.letterId)).toMatchObject({ contractWith: [] });
  }));

  it("is asked about the closing first only when it is near", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await agreed(tx);
    await say(tx, buyerId, letterId, "CONTRACT", "aligned");
    const closes = async () => (await readExchange(sellerId, letterId)).outcome!.closes;
    expect(await closes()).toBe(false);
    await tx.loiNegotiation.update({ data: { contractAt: new Date(Date.now() - 80 * 86_400_000) }, where: { id: letterId } });
    expect(await closes()).toBe(true);
  }));

  it("finds their own name in the form for the seller, and cannot save it empty", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await agreed(tx);
    expect((await readExchange(sellerId, letterId)).suggested).toMatchObject({ name: "Nora Ellison" });
    expect((await readExchange(buyerId, letterId)).suggested).toBeNull();
    expect(await refusal(tx, () => saveSeller(sellerId, letterId, null))).toMatchObject({ errors: { name: "Enter the legal name." } });
  }));

  it("sees who else is still waiting, and nobody of those learns of it", () => undone(async (tx) => {
    const deal = await agreed(tx);
    const other = await rival(tx, deal, "Omar Haddad");
    const elsewhere = await otherHome(tx, deal);
    expect((await readExchange(deal.sellerId, deal.letterId)).others).toEqual([
      { about: "Omar H.", href: `/messages/${other.conversationId}`, id: expect.any(String), person: expect.objectContaining({ name: "Omar H." }), stands: "Your turn to answer" },
    ]);
    expect((await readExchange(deal.buyerId, deal.letterId)).others).toMatchObject([{ href: `/messages/${elsewhere.conversationId}` }]);
    expect(await readExchange(other.buyerId, other.letterId)).toMatchObject({ agreedWith: [], others: [], outcome: null });
  }));

  it("is led back to it from the map, once nothing waits", () => undone(async (tx) => {
    const deal = await sentLetter(tx);
    await submit(tx, deal.sellerId, deal.letterId, { closingDays: 45 });
    expect(await nextForBuyer(deal.buyerId)).toMatchObject({ id: deal.letterId, kind: "letter", name: "Nora" });
    await endLetter(deal.buyerId, "agree", await seen(tx, deal.letterId));
    expect(await nextForBuyer(deal.buyerId)).toEqual({ at: "", id: deal.letterId, kind: "agreed", name: "Nora" });
    await say(tx, deal.buyerId, deal.letterId, "FELL_THROUGH", "aligned");
    expect(await nextForBuyer(deal.buyerId)).toBeNull();
  }));
});
