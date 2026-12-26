import { describe, expect, it } from "vitest";
import { putDraft, READY, sentLetter, submit, write } from "../../../../../../server/loi/letters.test-helper";
import { saveOwnCosts } from "../../../../../../server/loi/own-costs";
import { person, undone } from "../../../../../../server/test/database";

const put = async (userId: string, letterId: string, body: unknown) => {
  const response = await putDraft(userId, letterId, JSON.stringify(body));
  return { status: response.status, text: await response.text() };
};

describe("saving a draft over HTTP", () => {
  it("never answers with what the other side keeps to itself", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    await submit(tx, sellerId, letterId, { closingDays: 45 });
    await saveOwnCosts(buyerId, letterId, { agent: null, other: 7_654_321 });
    await saveOwnCosts(sellerId, letterId, { agent: { cents: 3_133_777 }, other: 1_234_567 });
    const drafts = async (userId: string, special: string) => [await write(tx, userId, letterId, READY), await write(tx, userId, letterId, { ...READY, special })] as const;
    const [buyers, sellers] = [await drafts(buyerId, "The buyer's draft"), await drafts(sellerId, "The seller's draft")];
    for (const [userId, [old, now], own, secrets] of [[buyerId, buyers, "The buyer's", /3133777|1234567|The seller's/], [sellerId, sellers, "The seller's", /7654321|The buyer's/]] as const) {
      // A page that knows of no draft, one that remembers an older one, and one that knows of this one.
      for (const [version, expected] of [[0, 409], [old, 409], [now, 200]] as const) {
        const { status, text } = await put(userId, letterId, { sequence: 2, terms: { ...READY, closingDays: 21 }, version });
        expect([status, text.includes(own)]).toEqual([expected, expected === 409]);
        expect(text).not.toMatch(secrets);
      }
    }
  }));

  it("answers a stranger as if there was no letter, and an old page with what changed", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    const body = { sequence: 1, terms: READY, version: 0 };
    expect((await put(await person(tx, ["BUYER"]), letterId, body)).status).toBe(404);
    await submit(tx, sellerId, letterId, { closingDays: 45 });
    const { status, text } = await put(buyerId, letterId, body);
    expect([status, JSON.parse(text).code]).toEqual([409, "LETTER_CHANGED"]);
  }));
});
