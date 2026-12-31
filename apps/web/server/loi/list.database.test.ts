import { paidBy, type LoiTerms } from "@liber/validators";
import { describe, expect, it } from "vitest";
import { home, undone } from "../test/database";
import { endLetter } from "./answer";
import { letterCounts } from "./letters";
import { myLetters } from "./list";
import { openDeal, pass, READY, rival, seen, sentLetter, submit, write } from "./letters.test-helper";
import { saveOwnCosts } from "./own-costs";
import { readExchange } from "./read";
import { startLetter } from "./start";

describe("the list of letters", () => {
  it("puts the letters for one home next to each other, each by its newest version and with the seller's own sums", () => undone(async (tx) => {
    const deal = await sentLetter(tx);
    const other = await rival(tx, deal, "Omar Haddad", { closingDays: 21, price: 118_000_000 });
    await submit(tx, deal.sellerId, deal.letterId, { price: 112_000_000 });

    const { open, past, pastTotal, side, sides, turns } = await myLetters(deal.sellerId);
    expect({ past, pastTotal, side, sides, turns }).toEqual({ past: [], pastTotal: 0, side: "SELLER", sides: ["SELLER"], turns: { BUYER: 0, SELLER: 1 } });
    // The one that waits for the seller comes first.
    expect(open.map(({ id, other: { name }, price, state }) => ({ id, name, price, state }))).toEqual([
      { id: other.letterId, name: "Omar H.", price: 1_180_000, state: "mine" }, { id: deal.letterId, name: "Maya R.", price: 1_120_000, state: "theirs" },
    ]);
    expect(open[0]).toMatchObject({ complete: false, glance: { closing: "21 days", contingencies: ["Inspection 10 days"], paying: "Cash" }, label: "Your turn to answer", turn: "you" });

    expect(await letterCounts(deal.sellerId)).toEqual({ byHome: new Map([[deal.propertyId, { agreed: [], onHold: 0, open: 2, runsOut: null, yourTurn: 1 }]]), open: 2, total: 2 });
    expect(await letterCounts(deal.buyerId)).toEqual({ byHome: new Map(), open: 1, total: 1 });

    // Side by side they stand in the order they came in, whoever answers when.
    expect(open[1]!.since < open[0]!.since).toBe(true);
    expect([(await readExchange(deal.sellerId, deal.letterId)).forHome, (await readExchange(deal.buyerId, deal.letterId)).forHome]).toEqual([2, 0]);

    // Noted in one letter it counts in both, or they could not be held against each other.
    await saveOwnCosts(deal.sellerId, other.letterId, { agent: { bps: 250 }, other: null });
    expect((await myLetters(deal.sellerId)).open.map(({ cash }) => cash)).toEqual([open[0]!.cash! - 29_500, open[1]!.cash! - 28_000]);
    // Neither buyer learns of the other one, or of what the seller noted.
    const [theirs] = (await myLetters(other.buyerId)).open;
    expect(theirs).toMatchObject({ badges: [], id: other.letterId, other: { name: "Nora E." }, state: "theirs" });
    expect(theirs!.cash).toBeGreaterThan(1_180_000);
    expect(JSON.stringify(await myLetters(other.buyerId))).not.toMatch(/29500|Maya/);
  }));

  it("says of a sum what is not in it while nobody knows whether the home is in the city", () => undone(async (tx) => {
    const sums = async (city: LoiTerms["city"]) => {
      const { buyerId, letterId, sellerId } = await sentLetter(tx, { city, price: 560_000_000, retrofit: paidBy("NONE") });
      const lineOf = async (id: string) => { const line = (await myLetters(id)).open.find((one) => one.id === letterId)!; return { beside: line.beside, cash: line.cash!, complete: line.complete }; };
      return { buyer: await lineOf(buyerId), seller: await lineOf(sellerId) };
    };
    const [inside, unsure, outside] = [await sums("YES"), await sums("UNSURE"), await sums("NO")];
    // $25,200 for the city and 4% of the price for Measure ULA.
    expect([outside.seller, inside.seller]).toEqual([{ beside: [], cash: outside.seller.cash, complete: true }, { beside: [], cash: outside.seller.cash - 25_200 - 224_000, complete: true }]);
    expect(unsure.seller).toEqual({ beside: [`or $${inside.seller.cash.toLocaleString("en-US")} if the home is in the City of Los Angeles`], cash: outside.seller.cash, complete: false });
    expect(unsure.buyer).toEqual(outside.buyer);
  }));

  it("lists a first letter for its buyer alone, and only once something is written in it", () => undone(async (tx) => {
    const { buyerId, conversationId, sellerId } = await openDeal(tx);
    const letterId = await startLetter(buyerId, conversationId);
    expect(await myLetters(buyerId)).toMatchObject({ open: [], past: [], sides: [] });
    await write(tx, buyerId, letterId, { ...READY, price: 105_000_000 });
    expect((await myLetters(buyerId)).open).toMatchObject([{ deadline: null, label: "Not submitted yet", price: 1_050_000, state: "unsent" }]);
    expect(await myLetters(sellerId)).toMatchObject({ open: [], past: [], sides: [] });
    expect([(await letterCounts(buyerId)).total, (await letterCounts(sellerId)).total]).toEqual([1, 0]);
  }));

  it("shows one home alone when somebody asks for it, and everything when nothing came in for it", () => undone(async (tx) => {
    const deal = await sentLetter(tx);
    const elsewhere = await rival(tx, { propertyId: await home(tx, deal.sellerId), sellerId: deal.sellerId }, "Omar Haddad");
    const idsFor = async (homeId: string, who = deal.sellerId) => { const { filtered, open } = await myLetters(who, { homeId }); return { filtered, ids: open.map(({ id }) => id) }; };
    expect(await idsFor(deal.propertyId)).toEqual({ filtered: true, ids: [deal.letterId] });
    for (const unknown of ["", "nothing", deal.conversationId]) expect(await idsFor(unknown)).toEqual({ filtered: false, ids: [deal.letterId, elsewhere.letterId] });
    // A buyer asks for the home they want: it is one of their letters already.
    expect(await idsFor(deal.propertyId, deal.buyerId)).toEqual({ filtered: false, ids: [deal.letterId] });
  }));

  it("keeps finished letters below, a few at a time", () => undone(async (tx) => {
    const deal = await sentLetter(tx);
    await endLetter(deal.sellerId, "decline", await seen(tx, deal.letterId));
    const late = await rival(tx, deal, "Omar Haddad");
    await pass(tx, late.letterId);
    expect((await readExchange(deal.sellerId, deal.letterId)).forHome).toBe(0);
    expect(await letterCounts(deal.sellerId)).toEqual({ byHome: new Map(), open: 0, total: 2 });
    const all = await myLetters(deal.sellerId);
    expect([all.open, all.past.map(({ label }) => label).sort(), all.pastTotal]).toEqual([[], ["Declined", "Expired"], 2]);
    expect(await myLetters(deal.sellerId, { past: 1 })).toMatchObject({ past: [{ id: expect.any(String) }], pastTotal: 2 });
  }));

  it("keeps what somebody buys apart from what they sell", () => undone(async (tx) => {
    const deal = await sentLetter(tx);
    await tx.user.update({ data: { roles: ["BUYER", "SELLER"] }, where: { id: deal.buyerId } });
    await tx.sellerAccess.upsert({ create: { status: "APPROVED", userId: deal.buyerId }, update: { status: "APPROVED" }, where: { userId: deal.buyerId } });
    const second = await rival(tx, { propertyId: await home(tx, deal.buyerId), sellerId: deal.buyerId }, "Omar Haddad");
    expect(await myLetters(deal.buyerId, { side: "BUYER" })).toMatchObject({ open: [{ id: deal.letterId }], side: "BUYER", sides: ["BUYER", "SELLER"] });
    expect(await myLetters(deal.buyerId, { side: "SELLER" })).toMatchObject({ open: [{ id: second.letterId }], side: "SELLER" });
  }));
});
