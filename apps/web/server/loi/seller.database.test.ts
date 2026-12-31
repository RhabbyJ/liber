import type { LoiSeller } from "@liber/validators";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { endDeals } from "../deals/deals";
import { as, form, person, refusal, undone } from "../test/database";
import { nameSeller } from "./actions";
import { endLetter } from "./answer";
import { rival, seen, sentLetter, submit } from "./letters.test-helper";
import { letterPdf } from "./pdf";
import { readExchange } from "./read";
import { saveSeller } from "./seller";

const NORA: LoiSeller = { email: "nora@example.com", name: "Nora Evans Trust", phone: "" };

async function agreed(tx: Tx) {
  const deal = await sentLetter(tx);
  await endLetter(deal.sellerId, "agree", await seen(tx, deal.letterId));
  return deal;
}
const sees = async (userId: string, letterId: string) => (await readExchange(userId, letterId)).seller;

describe("who sells", () => {
  it("is added by the seller once both have agreed, for both to see, and can be corrected and taken back", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await agreed(tx);
    const terms = async () => tx.loiRevision.findMany({ orderBy: { sequence: "asc" }, select: { computedSummary: true, terms: true }, where: { negotiationId: letterId } });
    const before = await terms();
    expect(await sees(buyerId, letterId)).toBeNull();
    expect(await saveSeller(sellerId, letterId, NORA)).toEqual({ who: "Maya R." });
    expect([await sees(sellerId, letterId), await sees(buyerId, letterId)]).toEqual([NORA, NORA]);
    // It stands beside the terms: what both have agreed on is untouched.
    expect(await terms()).toEqual(before);

    const corrected = { ...NORA, name: "Nora Evans", phone: "(562) 555-0100" };
    await saveSeller(sellerId, letterId, corrected);
    expect(await sees(buyerId, letterId)).toEqual(corrected);
    await saveSeller(sellerId, letterId, null);
    expect(await sees(buyerId, letterId)).toBeNull();
  }));

  it("is nobody else's to say, and nothing before both agree", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    expect(await refusal(tx, () => saveSeller(sellerId, letterId, NORA))).toMatchObject({ code: "NOT_FOUND" });
    await submit(tx, sellerId, letterId, { closingDays: 45 });
    await endLetter(buyerId, "agree", await seen(tx, letterId));
    const stranger = await person(tx, ["ADMIN", "BUYER", "SELLER"]);
    for (const userId of [buyerId, stranger]) expect(await refusal(tx, () => saveSeller(userId, letterId, NORA))).toMatchObject({ code: "NOT_FOUND" });
  }));

  it("stays in the letter it was added to", () => undone(async (tx) => {
    const deal = await agreed(tx);
    const other = await rival(tx, deal, "Omar Haddad");
    await endLetter(deal.sellerId, "agree", await seen(tx, other.letterId));
    await saveSeller(deal.sellerId, deal.letterId, NORA);
    expect([await sees(other.buyerId, other.letterId), await sees(deal.sellerId, other.letterId)]).toEqual([null, null]);
  }));

  it("rests while the chat does, and says so", () => undone(async (tx) => {
    const { buyerId, inviteId, letterId, sellerId } = await agreed(tx);
    await saveSeller(sellerId, letterId, NORA);
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: sellerId } });
    expect(await refusal(tx, () => saveSeller(sellerId, letterId, null))).toMatchObject({ code: "DEAL_CLOSED", message: expect.stringMatching(/^Your contact was not saved\. Your seller account is on hold\./) });
    await tx.sellerAccess.update({ data: { status: "APPROVED" }, where: { userId: sellerId } });
    await endDeals(tx, { actorId: buyerId, inviteIds: [inviteId], reason: "CLOSED_BY_BUYER" });
    expect(await refusal(tx, () => saveSeller(sellerId, letterId, null))).toMatchObject({ code: "DEAL_CLOSED", message: "Your contact was not saved. Maya ended this chat." });
    // What stands in the letter both agreed on stays there.
    expect([await sees(buyerId, letterId), await sees(sellerId, letterId)]).toEqual([NORA, NORA]);
  }));

  it("stands in the PDF of both", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await agreed(tx);
    const paper = async (userId: string) => { const letter = await readExchange(userId, letterId); return Buffer.from(await letterPdf(letter, letter.shown!)); };
    for (const userId of [buyerId, sellerId]) {
      const without = await paper(userId);
      expect((await paper(userId)).equals(without)).toBe(true);
      await saveSeller(sellerId, letterId, NORA);
      expect((await paper(userId)).equals(without)).toBe(false);
      await saveSeller(sellerId, letterId, null);
    }
  }));

  it("wants a name and one way to reach them, or nothing", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await agreed(tx);
    const send = (fields: Record<string, string>) => as(sellerId, () => nameSeller(null, form({ letterId, ...fields })));
    expect(await send({ email: "", name: "Nora Evans", phone: "" })).toMatchObject({ errors: { email: "Add an email or a phone number." }, ok: false });
    expect(await sees(buyerId, letterId)).toBeNull();
    expect(await send({ email: NORA.email, name: ` ${NORA.name} `, phone: "" })).toMatchObject({ message: "Saved. Maya can see it.", ok: true });
    expect(await sees(buyerId, letterId)).toEqual(NORA);
    expect(await send({ email: "", name: "", phone: " " })).toMatchObject({ message: "Removed", ok: true });
    expect(await sees(buyerId, letterId)).toBeNull();
  }));
});
