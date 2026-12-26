import { expect, it } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, lockMyDeal } from "../deals/deals";
import { buyer, person, undone, waitingDeal } from "../test/database";
import { alone, minutesAgo } from "./fixtures.test-helper";
import { numbers, WEEKS } from "./numbers";

const DAY = 24 * 60;
const joined = async (tx: Tx, daysAgo: number) =>
  tx.user.update({ data: { createdAt: minutesAgo(daysAgo * DAY) }, where: { id: await person(tx, ["BUYER"]) } });

/** What a test added to each number: [now, this week, the week before]. */
async function added(run: () => Promise<void>) {
  const before = await numbers();
  await run();
  const after = await numbers();
  return Object.fromEntries(after.measures.map(({ each, now, weeks }, index) => {
    const was = before.measures[index]!;
    return [each, [now === null ? null : now - was.now!, weeks[WEEKS - 1]! - was.weeks[WEEKS - 1]!, weeks[WEEKS - 2]! - was.weeks[WEEKS - 2]!]];
  }));
}

it("counts people in the week they came, and those from before the lines only in the total", () => undone(async (tx) => {
  await alone(tx);
  const change = await added(async () => {
    await joined(tx, 0);
    await joined(tx, 6.9);
    await joined(tx, 7.1);
    await joined(tx, 100);
  });
  expect(change["New people"]).toEqual([4, 2, 1]);
}));

it("follows a deal from the invite to the chat", () => undone(async (tx) => {
  await alone(tx);
  let deal!: Awaited<ReturnType<typeof waitingDeal>>;
  const invited = await added(async () => { deal = await waitingDeal(tx); });
  expect(invited).toMatchObject({
    "Buyers published": [1, 1, 0], "Chats opened": [0, 0, 0], "Invites answered": [null, 0, 0], "Invites sent": [null, 1, 0], "New people": [2, 2, 0],
  });
  const answered = await added(async () => { await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal)); });
  expect(answered).toMatchObject({ "Chats opened": [1, 1, 0], "Invites answered": [null, 1, 0], "Invites sent": [null, 0, 0] });
  // On hold, it is nobody's open chat. That it was opened stays true.
  const held = await added(async () => { await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: deal.sellerId } }); });
  expect(held).toMatchObject({ "Chats opened": [-1, 0, 0], "Homes verified": [-1, 0, 0] });
}));

it("does not count a hidden profile as published", () => undone(async (tx) => {
  await alone(tx);
  const { profileId } = await buyer(tx);
  const change = await added(async () => { await tx.buyerProfile.update({ data: { hiddenAt: new Date(), hiddenReason: "x" }, where: { id: profileId } }); });
  expect(change["Buyers published"]).toEqual([-1, -1, 0]);
}));

it("says from when to when each week goes, up to this moment", async () => {
  const { measures, weeks } = await numbers();
  expect(weeks).toHaveLength(WEEKS);
  for (const { weeks: counts } of measures) expect(counts).toHaveLength(WEEKS);
  expect(weeks.every(({ from }, index) => index === 0 || from === weeks[index - 1]!.to)).toBe(true);
  expect(Math.abs(Date.parse(weeks.at(-1)!.to) - Date.now())).toBeLessThan(60_000);
});
