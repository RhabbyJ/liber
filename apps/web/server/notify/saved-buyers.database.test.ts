import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { blockPerson } from "../deals/deals";
import { buyer, seller, undone } from "../test/database";
import { jobs } from "./saved-buyers";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const run = () => jobs[0]!.run({ deadline: Date.now() + 20_000, now: new Date() });
const told = async (tx: Tx, userId: string) => (await tx.notification.findMany({ orderBy: { createdAt: "asc" }, where: { type: "SAVED_CHANGED", userId } })).map(({ body, href, title }) => ({ body, href, title }));

/** Nora saved Maya yesterday and looked at her then, when she went up to $1.05M. An hour ago Maya changed something. */
async function saved(tx: Tx, { change = {}, mark = {} }: { change?: object; mark?: object } = {}) {
  const sellerId = await seller(tx);
  const { profileId, userId: buyerId } = await buyer(tx, "Maya Rivera", { budgetMax: 1_200_000, criteriaChangedAt: ago(60), ...change });
  await tx.sellerBuyerMark.create({ data: { buyerProfileId: profileId, lastViewedAt: ago(24 * 60), savedAt: ago(24 * 60), seenAreas: [], seenBudgetMax: 1_050_000, sellerId, ...mark } });
  return { buyerId, profileId, sellerId };
}

describe("news about saved buyers", () => {
  it("are told once, with the new budget when that is what changed", () => undone(async (tx) => {
    const [more, other] = [await saved(tx), await saved(tx, { mark: { seenBudgetMax: 1_200_000 } })];
    await run();
    await run();
    expect(await told(tx, more.sellerId)).toEqual([{ body: "Now up to $1,200,000", href: `/buyers/${more.profileId}`, title: "News from Maya R., whom you saved" }]);
    expect(await told(tx, other.sellerId)).toMatchObject([{ body: "They changed what they look for, or came back." }]);
    expect(await tx.emailOutbox.findMany({ select: { data: true, kind: true }, where: { userId: more.sellerId } })).toMatchObject([{ data: { subject: "News about a buyer you saved", text: "" }, kind: "SAVED_CHANGED" }]);

    // Maya goes on changing: the next day is soon enough, and the new line takes the place of the unread one.
    await tx.buyerProfile.update({ data: { budgetMax: 1_300_000, criteriaChangedAt: ago(11) }, where: { id: more.profileId } });
    await run();
    expect(await told(tx, more.sellerId)).toMatchObject([{ body: "Now up to $1,200,000" }]);
    await tx.notification.updateMany({ data: { createdAt: ago(25 * 60) }, where: { userId: more.sellerId } });
    await run();
    expect(await told(tx, more.sellerId)).toMatchObject([{ body: "Now up to $1,300,000" }]);
  }), 30_000);

  it("are none for whoever has seen it, no longer has the buyer saved, or could not find them", () => undone(async (tx) => {
    const none = [
      await saved(tx, { mark: { lastViewedAt: ago(30) } }), await saved(tx, { mark: { savedAt: null } }), await saved(tx, { mark: { savedAt: ago(5) } }),
      await saved(tx, { change: { criteriaChangedAt: ago(5) } }), await saved(tx, { change: { criteriaChangedAt: ago(4 * 24 * 60) } , mark: { lastViewedAt: ago(9 * 24 * 60), savedAt: ago(9 * 24 * 60) } }),
      await saved(tx, { change: { status: "PAUSED" } }), await saved(tx, { change: { hiddenAt: ago(60) } }),
    ];
    const [blocked, stopped] = [await saved(tx), await saved(tx)];
    await blockPerson(tx, { blockedId: blocked.sellerId, blockerId: blocked.buyerId });
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: stopped.sellerId } });
    await run();
    for (const { sellerId } of [...none, blocked, stopped]) expect(await told(tx, sellerId)).toEqual([]);
  }), 30_000);
});
