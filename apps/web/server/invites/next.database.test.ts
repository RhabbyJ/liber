import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { Tx } from "../core/db";
import { acceptDeal, endDeals, lockMyDeal } from "../deals/deals";
import { buyer, home, invite, seller, undone } from "../test/database";
import { nextForBuyer } from "./next";

const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000);
/** A tour both have agreed on. */
const tour = (tx: Tx, conversationId: string, [byId, answeredId]: [string, string], hours: number) => tx.tour.create({
  data: { clientActionId: randomUUID(), conversationId, decidedAt: new Date(), decidedByUserId: answeredId, durationMinutes: 60, proposedByUserId: byId, slots: [inHours(hours)], startsAt: inHours(hours), status: "CONFIRMED" },
});

it("is the invite that runs out first or the next tour, whichever is sooner, and nothing that is answered, over or on hold", () => undone(async (tx) => {
  const [nora, theo] = [await seller(tx, "Nora Ellison"), await seller(tx, "Theo Marsh")];
  const { profileId, userId } = await buyer(tx);
  const send = async (sellerId: string, hours: number) => invite(tx, { hours, profileId, propertyId: await home(tx, sellerId), sellerId });
  expect(await nextForBuyer(userId)).toBeNull();

  const late = await send(nora, 40);
  const soon = await send(theo, 5);
  expect(await nextForBuyer(userId)).toEqual({ at: expect.any(String), id: soon.inviteId, kind: "invite", name: "Theo" });
  await endDeals(tx, { actorId: userId, inviteIds: [soon.inviteId], reason: "DECLINED" });
  expect(await nextForBuyer(userId)).toMatchObject({ id: late.inviteId, name: "Nora" });

  const talk = await send(theo, 20);
  await acceptDeal(tx, await lockMyDeal(tx, userId, { inviteId: talk.inviteId }));
  expect(await nextForBuyer(userId)).toMatchObject({ id: late.inviteId });
  await tour(tx, talk.conversationId, [theo, userId], 30);
  expect(await nextForBuyer(userId)).toMatchObject({ kind: "tour" });

  // The home of the tour, and then of the invite, has to be verified again.
  const verify = (inviteId: string) => tx.$executeRaw`UPDATE public."SellerProperty" SET "ownershipVerificationStatus" = 'REJECTED' WHERE id = (SELECT "propertyId" FROM public."Invite" WHERE id = ${inviteId})`;
  await verify(talk.inviteId);
  expect(await nextForBuyer(userId)).toMatchObject({ id: late.inviteId });
  await verify(late.inviteId);
  expect(await nextForBuyer(userId)).toBeNull();
}));
