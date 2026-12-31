import { afterEach, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, lockMyDeal } from "../deals/deals";
import { endLetter } from "../loi/answer";
import { seen, submit } from "../loi/letters.test-helper";
import { startLetter } from "../loi/start";
import { buyer, home, person, seller, undone, waitingDeal } from "../test/database";
import { alone, minutesAgo } from "./fixtures.test-helper";
import { numbers, WEEKS } from "./numbers";

const DAY = 24 * 60;
const joined = async (tx: Tx, daysAgo: number, roles: ("BUYER" | "SELLER")[] = ["BUYER"]) =>
  tx.user.update({ data: { createdAt: minutesAgo(daysAgo * DAY) }, where: { id: await person(tx, roles) } });

/** What a test added to each number: [now, this week, the week before]. */
async function added(run: () => Promise<unknown>) {
  const measures = async () => (await numbers()).groups.flatMap((group) => group.measures);
  const before = await measures();
  await run();
  return Object.fromEntries((await measures()).map(({ label, now, weeks }, index) => {
    const was = before[index]!;
    return [label, [now - was.now, weeks[WEEKS - 1]! - was.weeks[WEEKS - 1]!, weeks[WEEKS - 2]! - was.weeks[WEEKS - 2]!]];
  }));
}

afterEach(() => { vi.unstubAllEnvs(); });

it("counts people in the week they came, and those from before the weeks only in the total", () => undone(async (tx) => {
  await alone(tx);
  const change = await added(async () => {
    await joined(tx, 0);
    await joined(tx, 6.9, ["BUYER", "SELLER"]);
    await joined(tx, 7.1);
    await joined(tx, 100);
    const { id } = await joined(tx, 0);
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id } });
  });
  expect(change).toMatchObject({ Buyers: [4, 2, 1], Sellers: [1, 1, 0] });
}));

it("follows a deal from the invite to the sale", () => undone(async (tx) => {
  await alone(tx);
  let deal!: Awaited<ReturnType<typeof waitingDeal>>;
  const invited = await added(async () => { deal = await waitingDeal(tx); });
  expect(invited).toMatchObject({ Buyers: [1, 1, 0], "Invites sent": [1, 1, 0], "Open chats": [0, 0, 0], "Published profiles": [1, 1, 0], Replies: [0, 0, 0], Sellers: [1, 1, 0] });
  const answered = await added(async () => { await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal)); });
  expect(answered).toMatchObject({ "Invites sent": [0, 0, 0], "Open chats": [1, 1, 0], Replies: [1, 1, 0] });
  // On hold, it is nobody's open chat. That it was opened stays true.
  const access = (status: "APPROVED" | "SUSPENDED") => tx.sellerAccess.update({ data: { status }, where: { userId: deal.sellerId } });
  expect(await added(() => access("SUSPENDED"))).toMatchObject({ "Open chats": [-1, 0, 0], "Verified homes": [-1, 0, 0] });
  await access("APPROVED");
  let id!: string;
  const sent = await added(async () => {
    id = await startLetter(deal.buyerId, deal.conversationId);
    await submit(tx, deal.buyerId, id);
  });
  expect(sent).toMatchObject({ "Letters sent": [1, 1, 0], "Terms agreed": [0, 0, 0] });
  expect(await added(async () => endLetter(deal.sellerId, "agree", await seen(tx, id)))).toMatchObject({ "Letters sent": [0, 0, 0], "Terms agreed": [1, 1, 0], "Under contract": [0, 0, 0] });
  const says = (data: { contractAt?: Date; fellThroughAt?: Date | null; saleClosedAt?: Date }) => added(() => tx.loiNegotiation.update({ data: { ...data, outcomeByUserId: deal.sellerId }, where: { id } }));
  expect(await says({ contractAt: new Date() })).toMatchObject({ "Terms agreed": [0, 0, 0], "Under contract": [1, 1, 0] });
  // Nobody is under contract any more. That they were stays true.
  expect(await says({ fellThroughAt: new Date() })).toMatchObject({ Sold: [0, 0, 0], "Under contract": [-1, 0, 0] });
  expect(await says({ fellThroughAt: null, saleClosedAt: new Date() })).toMatchObject({ Sold: [1, 1, 0], "Under contract": [0, 0, 0] });
}));

it("counts neither a hidden profile nor a home that only testing mode has opened", () => undone(async (tx) => {
  await alone(tx);
  const { profileId } = await buyer(tx);
  expect((await added(() => tx.buyerProfile.update({ data: { hiddenAt: new Date(), hiddenReason: "x" }, where: { id: profileId } })))["Published profiles"]).toEqual([-1, -1, 0]);
  const change = await added(async () => {
    const id = await home(tx, await seller(tx));
    const { identityVersion } = await tx.sellerProperty.findUniqueOrThrow({ select: { identityVersion: true }, where: { id } });
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "NOT_SUBMITTED", testApprovedVersion: identityVersion }, where: { id } });
    expect(await tx.sellerProperty.findUnique({ select: { ready: true }, where: { id } })).toEqual({ ready: true });
  });
  expect(change["Verified homes"]).toEqual([0, 0, 0]);
}));

it("counts plans and ID checks that were paid with real money, once real cards are taken", () => undone(async (tx) => {
  await alone(tx);
  for (const [name, value] of [["STRIPE_SECRET_KEY", "sk_live_x"], ["STRIPE_WEBHOOK_SECRET", "x"]]) vi.stubEnv(name!, value!);
  const userId = await person(tx, ["SELLER"]);
  const before = (await numbers()).monthly!;
  const plan = (id: string, data: { isLive?: boolean; plan: "PLUS" | "PRO"; renews?: boolean; status?: "ACTIVE" | "ENDED" }) => tx.sellerSubscription.create({
    data: { createdAt: new Date(), customerId: "cus", id, isLive: true, readAt: new Date(), renews: true, status: "ACTIVE", until: new Date(Date.now() + 86_400_000), userId, ...data },
  });
  const check = (data: { amountCents?: number; isLive?: boolean; status: "REFUNDED" | "VERIFIED" }) => tx.identityCheck.create({
    data: { amountCents: 1_900, expiresAt: new Date(Date.now() + 86_400_000), isLive: true, nameOnId: "Test Person", paidAt: new Date(), userId, verifiedAt: new Date(), ...data },
  });
  const change = await added(async () => {
    await plan("plus", { plan: "PLUS" });
    await plan("pro", { plan: "PRO" });
    await plan("cancelled", { plan: "PRO", renews: false });
    await plan("over", { plan: "PRO", renews: false, status: "ENDED" });
    await plan("test", { isLive: false, plan: "PRO" });
    await check({ status: "VERIFIED" });
    await check({ status: "REFUNDED" });
    await check({ isLive: false, status: "VERIFIED" });
  });
  expect(change).toMatchObject({ "ID checks paid": [1, 1, 0], "Plus plans": [1, 1, 0], "Pro plans": [2, 3, 0] });
  expect((await numbers()).monthly! - before).toBe(19 + 39);
}));

it("has the end of each week, up to this moment, and no money where nothing can be paid", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "");
  const { groups, monthly, weeks } = await numbers();
  expect(weeks).toHaveLength(WEEKS);
  for (const { weeks: counts } of groups.flatMap(({ measures }) => measures)) expect(counts).toHaveLength(WEEKS);
  expect(Math.abs(Date.parse(weeks.at(-1)!) - Date.now())).toBeLessThan(60_000);
  expect([groups.length, monthly]).toEqual([2, null]);
});
