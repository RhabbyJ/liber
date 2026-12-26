import { NO_CONTACT, paidBy } from "@liber/validators";
import { describe, expect, it } from "vitest";
import { person, refusal, undone } from "../test/database";
import { earlierLetters } from "./earlier";
import { otherHome, READY, rival, sentLetter, submit } from "./letters.test-helper";
import { readExchange } from "./read";

describe("terms of earlier letters", () => {
  it("come from the newest version somebody sent about each other home, without names, sums or anybody else's", () => undone(async (tx) => {
    const first = await sentLetter(tx, { closingDays: 21, special: "Keys at noon." });
    const next = await otherHome(tx, first);
    await submit(tx, first.sellerId, first.letterId, { closingDays: 60 });
    await submit(tx, first.buyerId, first.letterId, { closingDays: 25, escrow: paidBy("SELLER") });

    const { letters, more } = await earlierLetters(first.buyerId, next.letterId);
    expect([letters, more]).toEqual([[{
      home: expect.stringMatching(/Test Grove Ave$/), id: expect.any(String), sentAt: expect.any(String),
      terms: expect.objectContaining({ closingDays: 25, escrow: paidBy("SELLER"), financing: { type: "CASH" }, special: "Keys at noon." }), to: "Nora E.",
    }], false]);
    expect(JSON.stringify(letters)).not.toMatch(/Maya|example\.com|310 555|price|110000000|Company/);

    // Offered where there is something to offer: not in the letter it comes from, and to nobody else.
    expect((await readExchange(first.buyerId, next.letterId)).writing!.earlier).toBe(true);
    expect((await readExchange(first.sellerId, first.letterId)).writing!.earlier).toBe(false);
    expect(await earlierLetters(first.buyerId, first.letterId)).toEqual({ letters: [], more: false });
    expect(await refusal(tx, () => earlierLetters(next.sellerId, next.letterId))).toMatchObject({ code: "NOT_FOUND" }); // not submitted yet
    const stranger = await person(tx, ["ADMIN", "BUYER", "SELLER"]);
    expect(await refusal(tx, () => earlierLetters(stranger, first.letterId))).toMatchObject({ code: "NOT_FOUND" });
  }));

  it("never carry what one buyer wrote into a seller's answer to another", () => undone(async (tx) => {
    const first = await sentLetter(tx, { escrowCompany: { ...NO_CONTACT, name: "Olive Osei" }, included: ["Dryer"], special: "Our baby is due in May." });
    const { letterId } = await rival(tx, first, "Omar Haddad");
    await submit(tx, first.sellerId, first.letterId, { closingDays: 40, costsNote: "One bill for both." });

    const { letters: [counter, ...others] } = await earlierLetters(first.sellerId, letterId);
    expect(others).toEqual([]);
    expect(counter!.terms).toMatchObject({ closingDays: 40, costsNote: "One bill for both.", included: [], special: "" });
    expect(JSON.stringify(counter)).not.toMatch(/baby|Olive/);
  }));

  it("keep a text out as soon as somebody else has written in it, whatever was added since", () => undone(async (tx) => {
    const first = await sentLetter(tx, { included: ["Dryer"], special: "Our baby is due in May." });
    const { letterId } = await rival(tx, first, "Omar Haddad");
    await submit(tx, first.sellerId, first.letterId, { excluded: "The piano", included: ["Dryer", "Washer"], special: "Our baby is due in May. Keys at noon." });
    const { letters: [counter] } = await earlierLetters(first.sellerId, letterId);
    expect(counter!.terms).toMatchObject({ excluded: "The piano", included: [], special: "" });
  }));

  it("are the last ten exchanges, however many versions each has, and say when there are more", () => undone(async (tx) => {
    const first = await sentLetter(tx);
    for (let closingDays = 31; closingDays < 45; closingDays += 1) await submit(tx, first.buyerId, first.letterId, { closingDays });
    const homes: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      const next = await otherHome(tx, first);
      homes.push(next.letterId);
      if (index < 9) await submit(tx, first.buyerId, next.letterId, READY);
    }
    // Ten exchanges have been sent: the first with fifteen letters and nine with one.
    const ten = await earlierLetters(first.buyerId, homes[9]!);
    expect([ten.letters.length, ten.more, ten.letters.at(-1)!.terms.closingDays]).toEqual([10, false, 44]);
    await submit(tx, first.buyerId, homes[9]!, READY);
    const { letterId: here } = await otherHome(tx, first);
    const { letters, more } = await earlierLetters(first.buyerId, here);
    expect([letters.length, more, letters.some(({ terms }) => terms.closingDays === 44)]).toEqual([10, true, false]);
  }));
});
