import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionUser, undone } from "../test/database";
import { endLetter } from "./answer";
import { jobs } from "./jobs";
import { ago, lettersIn, linesIn, noticesOf, pass, READY, seen, sentLetter, submit, write } from "./letters.test-helper";
import { sayOutcome } from "./outcome";
import { startLetter } from "./start";

afterEach(() => vi.unstubAllEnvs());

const run = (name: "Ask" | "Expire" | "Remind") => jobs.find((job) => job.name.startsWith(name))!.run({ deadline: Date.now() + 5_000, now: new Date() });

describe("letters nobody answers", () => {
  it("expire once, keep the drafts, and both people hear of it", () => undone(async (tx) => {
    const { buyerId, conversationId, letterId, sellerId } = await sentLetter(tx);
    const answered = await sentLetter(tx);
    await endLetter(answered.sellerId, "decline", await seen(tx, answered.letterId));
    await write(tx, sellerId, letterId, { ...READY, closingDays: 60 });
    await run("Expire");
    expect(await lettersIn(tx, conversationId)).toMatchObject([{ closedReason: null }]);

    for (const late of [letterId, answered.letterId]) await pass(tx, late);
    expect((await run("Expire")).expired).toBeGreaterThan(0);
    await run("Expire");
    expect(await lettersIn(tx, conversationId)).toMatchObject([{ closedReason: "RESPONSE_EXPIRED", status: "EXPIRED" }]);
    expect(await lettersIn(tx, answered.conversationId)).toMatchObject([{ status: "DECLINED" }]);
    expect(await linesIn(tx, conversationId)).toEqual(["LOI_SUBMITTED", "LOI_EXPIRED"]);
    expect(await noticesOf(tx, buyerId)).toEqual(["The letter of intent expired"]);
    expect(await noticesOf(tx, sellerId)).toEqual(["The letter of intent expired"]);
    expect(await tx.loiDraft.count({ where: { ownerUserId: sellerId } })).toBe(1);
  }));

  /** Whom somebody was asked to answer before the time is up. */
  const reminders = async (tx: Parameters<typeof noticesOf>[0], userId: string) => (await noticesOf(tx, userId)).flatMap((title) => /^Reply to (\w+)/.exec(title)?.[1] ?? []);

  it("are remembered 24 and 4 hours before, by the person whose turn it is, once each", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    await run("Remind");
    expect(await reminders(tx, sellerId)).toEqual([]);
    await pass(tx, letterId, 25.1); // the job was late, and the reminder is still right
    await run("Remind");
    expect(await reminders(tx, sellerId)).toEqual(["Maya"]);

    const { letterId: next } = await submit(tx, buyerId, letterId, { closingDays: 45 });
    await pass(tx, next, 24.1);
    await run("Remind");
    await run("Remind");
    expect(await reminders(tx, sellerId)).toEqual(["Maya"]);
    await pass(tx, next, 20);
    await run("Remind");
    // The second one takes the place of the first.
    expect(await reminders(tx, sellerId)).toEqual(["Maya"]);
    expect((await tx.notification.findMany({ select: { eventKey: true }, where: { type: "LOI_EXPIRING", userId: sellerId } })).map(({ eventKey }) => eventKey?.split(":").at(-1))).toEqual(["4"]);
    expect(await noticesOf(tx, buyerId)).toEqual([]);
  }));

  it("wait while a review pauses the deal, and nobody is asked for what they cannot do", () => undone(async (tx) => {
    const { letterId, sellerId } = await sentLetter(tx);
    await pass(tx, letterId, 44.1);
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: sellerId } });
    await run("Remind");
    expect(await reminders(tx, sellerId)).toEqual([]);
    await tx.sellerAccess.update({ data: { status: "APPROVED" }, where: { userId: sellerId } });
    await run("Remind");
    expect(await reminders(tx, sellerId)).toEqual(["Maya"]);
  }));

  it("are still remembered when the review ends after both marks", () => undone(async (tx) => {
    const { letterId, sellerId } = await sentLetter(tx);
    const review = (status: "APPROVED" | "PENDING") => tx.sellerAccess.update({ data: { status }, where: { userId: sellerId } });
    await review("PENDING");
    for (const hours of [24.1, 20, 1.4]) { // 23.9, 3.9 and 2.5 hours are left
      await pass(tx, letterId, hours);
      if (hours === 1.4) await review("APPROVED");
      await run("Remind");
      expect(await reminders(tx, sellerId)).toEqual(hours === 1.4 ? ["Maya"] : []);
    }
    await run("Remind");
    expect(await reminders(tx, sellerId)).toEqual(["Maya"]);
  }));

  it("say when they run out on hold that nobody can submit anything until it is lifted", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: sellerId } });
    await pass(tx, letterId);
    await run("Expire");
    const said = async (userId: string) => (await tx.notification.findFirstOrThrow({ where: { type: "LOI_EXPIRED", userId } })).body;
    expect([await said(buyerId), await said(sellerId)]).toEqual(Array(2).fill("Once the hold is lifted, the same terms can be submitted again."));
  }));

  it("of people for whom letters are switched off do not stand in the way of the others", () => undone(async (tx) => {
    const off = [await sentLetter(tx), await sentLetter(tx)];
    for (const { letterId } of off) await pass(tx, letterId, 24.6);
    const on = await sentLetter(tx);
    await pass(tx, on.letterId, 24.2);
    vi.stubEnv("LIBER_LOI_V1_COHORT_USER_IDS", `${on.buyerId},${on.sellerId}`);
    expect(await run("Remind")).toEqual({ reminded: 1 });
    expect(await reminders(tx, on.sellerId)).toEqual(["Maya"]);
    for (const { sellerId } of off) expect(await reminders(tx, sellerId)).toEqual([]);
  }));

  it("close without a word while the feature is off", () => undone(async (tx) => {
    const { conversationId, letterId, sellerId } = await sentLetter(tx);
    await pass(tx, letterId);
    vi.stubEnv("LIBER_LOI_V1_ENABLED", "false");
    await run("Expire");
    expect(await lettersIn(tx, conversationId)).toMatchObject([{ status: "EXPIRED" }]);
    expect(await noticesOf(tx, sellerId)).toEqual(["Maya R. sent you a letter of intent"]);
  }));

  it("are over when both agree, and then both are asked how it went until one of them says it", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    await endLetter(sellerId, "agree", await seen(tx, letterId));
    const asked = (userId: string) => tx.notification.count({ where: { type: "LOI_CHECK_IN", userId } });
    await run("Ask");
    expect(await asked(buyerId)).toBe(0);
    await ago(tx, letterId, { closedAt: 7.1 });
    for (let again = 0; again < 2; again += 1) await run("Ask");
    expect([await asked(buyerId), await asked(sellerId)]).toEqual([1, 1]);

    await sayOutcome((await sessionUser(tx, buyerId))!, { letterId, say: "CONTRACT", was: "aligned" });
    // Whoever answers is not asked any more, and the other one reads the answer.
    expect(await asked(buyerId)).toBe(0);
    await run("Ask");
    expect(await asked(buyerId)).toBe(0);
    // The closing was planned for 30 days after the contract.
    await ago(tx, letterId, { closedAt: 40, contractAt: 37.1 });
    await run("Ask");
    expect(await asked(buyerId)).toBe(1);
    await sayOutcome((await sessionUser(tx, buyerId))!, { letterId, say: "SALE_CLOSED", was: "contract" });
    await run("Ask");
    expect(await asked(buyerId)).toBe(0);
  }));

  it("leave a letter alone that is not submitted yet", () => undone(async (tx) => {
    const { buyerId, conversationId } = await sentLetter(tx);
    await run("Expire");
    expect(await startLetter(buyerId, conversationId)).toBe((await lettersIn(tx, conversationId))[0]!.id);
    expect(await linesIn(tx, conversationId)).toEqual(["LOI_SUBMITTED"]);
  }));
});
