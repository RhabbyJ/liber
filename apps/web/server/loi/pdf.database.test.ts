import type { LoiOwnCosts, LoiTerms } from "@liber/validators";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { person, refusal, undone } from "../test/database";
import { endLetter } from "./answer";
import { oldLetter, READY, seen, sentLetter, submit } from "./letters.test-helper";
import { saveOwnCosts } from "./own-costs";
import { alignedPdf, costsPdf, letterPdf, wrapText } from "./pdf";
import { readExchange } from "./read";

const pagesOf = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();
async function aligned(tx: Tx, change: Partial<LoiTerms> = {}) {
  const deal = await sentLetter(tx, change);
  await endLetter(deal.sellerId, "agree", await seen(tx, deal.letterId));
  return deal;
}
/** The file of a letter as if every letter were the same one at the same time. */
async function paper(make: typeof costsPdf, userId: string, letterId: string, example: Awaited<ReturnType<typeof readExchange>>) {
  const { shown, ...letter } = await readExchange(userId, letterId);
  const { home, letterId: id, other, outcome } = example;
  return Buffer.from(await make({ ...letter, home, letterId: id, other, outcome, shown }, { ...shown!, sentAt: example.shown!.sentAt }));
}

describe("the agreed terms on paper", () => {
  it("are there once both agree, for the two of them alone", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    expect(await refusal(tx, () => alignedPdf(buyerId, letterId))).toMatchObject({ code: "NOT_ALIGNED" });
    await endLetter(sellerId, "agree", await seen(tx, letterId));
    for (const userId of [buyerId, sellerId]) {
      const { bytes, name } = await alignedPdf(userId, letterId);
      expect(name).toMatch(/^LiberDoor LOI [\w -]+\.pdf$/);
      expect(await pagesOf(bytes)).toBe(2);
      const own = await alignedPdf(userId, letterId, "costs");
      expect([own.name.startsWith("Only for you"), await pagesOf(own.bytes)]).toEqual([true, 1]);
    }
    // The one to pass on is the same for both.
    const [one, other] = [await alignedPdf(buyerId, letterId), await alignedPdf(sellerId, letterId)];
    expect(Buffer.from(one.bytes).equals(Buffer.from(other.bytes))).toBe(true);
    const stranger = await person(tx, ["ADMIN", "BUYER", "SELLER"]);
    expect(await refusal(tx, () => alignedPdf(stranger, letterId))).toMatchObject({ code: "NOT_FOUND" });
  }));

  it("give the buyer no hint of what the seller pays their own agent", () => undone(async (tx) => {
    const exchange = async (own?: LoiOwnCosts) => {
      const deal = await sentLetter(tx);
      if (own) await saveOwnCosts(deal.sellerId, deal.letterId, own);
      await submit(tx, deal.sellerId, deal.letterId, { closingDays: 45 });
      await endLetter(deal.buyerId, "agree", await seen(tx, deal.letterId));
      return deal;
    };
    const [plain, costly] = [await exchange(), await exchange({ agent: { cents: 3_133_777 }, other: 1_234_567 })];
    const [buyer, seller] = [await readExchange(plain.buyerId, plain.letterId), await readExchange(plain.sellerId, plain.letterId)];
    for (const make of [letterPdf, costsPdf]) expect((await paper(make, costly.buyerId, costly.letterId, buyer)).equals(await paper(make, plain.buyerId, plain.letterId, buyer))).toBe(true);
    // The letter the seller passes on does not tell either. Their own page does, so the comparison means something.
    const forSeller = async (make: typeof costsPdf) => (await paper(make, costly.sellerId, costly.letterId, seller)).equals(await paper(make, plain.sellerId, plain.letterId, seller));
    expect([await forSeller(letterPdf), await forSeller(costsPdf)]).toEqual([true, false]);
  }));

  it("have room for everything somebody wrote, in any script", () => undone(async (tx) => {
    const short = await aligned(tx);
    const long = await aligned(tx, { buyerName: "Zoë Nuñez-Østergård 李小龍", special: "The seller repairs the roof before the closing. ".repeat(80).trim(), vesting: "🏡\u0007 trust" });
    expect(await pagesOf((await alignedPdf(long.buyerId, long.letterId)).bytes)).toBeGreaterThan(await pagesOf((await alignedPdf(short.buyerId, short.letterId)).bytes));
  }));

  it.each([1, 3, 5, 7] as const)("print a letter from an earlier version of LiberDoor (calculation %i)", (version) => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await oldLetter(tx, version);
    await endLetter(sellerId, "agree", await seen(tx, letterId));
    for (const userId of [buyerId, sellerId]) {
      expect(await pagesOf((await alignedPdf(userId, letterId)).bytes)).toBeGreaterThanOrEqual(2);
      // The very first letters had no sums, so there is no page for them.
      const own = () => alignedPdf(userId, letterId, "costs");
      if (version === 1) expect(await refusal(tx, own)).toMatchObject({ code: "NOT_FOUND" });
      else expect(await pagesOf((await own()).bytes)).toBe(1);
    }
  }));
});

describe("lines of text", () => {
  const wrap = (text: string, width: number) => wrapText(text, (part) => Array.from(part).length, width);
  it("fit, and lose nothing", () => {
    expect(wrap("The roof is new.\n\nBring   the ladder.", 9)).toEqual(["The roof", "is new.", "", "Bring the", "ladder."]);
    const long = `${"x".repeat(25)} 🏡🏡🏡 ${READY.buyerName}`;
    const lines = wrap(long, 4);
    expect(lines.every((line) => Array.from(line).length <= 4)).toBe(true);
    expect(lines.join("").replaceAll(" ", "")).toBe(long.replaceAll(" ", ""));
  });
  it("keep a date together, and break what is longer than a line", () => {
    expect(wrap("until Dec\u00a024,\u00a02026 or later", 14)).toEqual(["until", "Dec 24, 2026", "or later"]);
    expect(wrap("The\u00a0roof\u00a0is\u00a0new.", 9)).toEqual(["The roof", "is new."]);
  });
});
