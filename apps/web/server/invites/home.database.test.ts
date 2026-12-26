import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET } from "../../app/api/property-images/[imageId]/route";
import { inviteList } from "./lists";
import { receivedInvite } from "./received";
import type { Tx } from "../core/db";
import { acceptDeal, blockPerson, endDeals, lockMyDeal } from "../deals/deals";
import { as, undone, waitingDeal } from "../test/database";
import { fakeStorage } from "../uploads/storage.test-helper";

vi.mock("../uploads/storage", async () => (await import("../uploads/storage.test-helper")).fakeStorage);

type Deal = Awaited<ReturnType<typeof waitingDeal>>;
type End = (tx: Tx, deal: Deal) => Promise<unknown>;

const by = (who: "buyerId" | "sellerId", reason: Parameters<typeof endDeals>[1]["reason"]): End => (tx, deal) => endDeals(tx, { actorId: deal[who], inviteIds: [deal.inviteId], reason });
const reply: End = async (tx, { buyerId, inviteId }) => acceptDeal(tx, await lockMyDeal(tx, buyerId, { inviteId }));
const archive: End = async (tx, deal) => {
  await by("sellerId", "HOME_ARCHIVED")(tx, deal);
  await tx.sellerProperty.update({ data: { archivedAt: new Date() }, where: { id: deal.propertyId } });
};
const runOut: End = (tx, { inviteId }) => tx.$executeRaw`UPDATE public."Invite" SET "expiresAt" = timezone('utc', now()) - interval '1 minute' WHERE id = ${inviteId}`;
const move: End = (tx, { propertyId }) => tx.sellerProperty.update({ data: { addressLine1: "9999 Another Street" }, where: { id: propertyId } });
const blocked: End = (tx, { buyerId, sellerId }) => blockPerson(tx, { blockedId: buyerId, blockerId: sellerId });
const block: End = (tx, { buyerId, sellerId }) => blockPerson(tx, { blockedId: sellerId, blockerId: buyerId });
const close: End = (tx, { sellerId }) => tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: "Test" }, where: { id: sellerId } });
const andLater = (end: End, later: End): End => async (tx, deal) => { await end(tx, deal); await later(tx, deal); };

/** What the buyer is told, and whether the listing stays open to them. */
const ENDINGS: [name: string, replied: boolean, end: End, reason: string, full: boolean][] = [
  ["the buyer declined", false, by("buyerId", "DECLINED"), "DECLINED_BY_YOU", true],
  ["nobody answered in time", false, runOut, "EXPIRED", true],
  ["the buyer ended the chat", true, by("buyerId", "CLOSED_BY_BUYER"), "ENDED_BY_YOU", true],
  ["the buyer declined, and the home was archived later", false, andLater(by("buyerId", "DECLINED"), archive), "DECLINED_BY_YOU", false],
  ["nobody answered in time, and the home was archived later", false, andLater(runOut, archive), "EXPIRED", false],
  ["the buyer ended the chat, and the home was archived later", true, andLater(by("buyerId", "CLOSED_BY_BUYER"), archive), "ENDED_BY_YOU", false],
  ["the buyer declined, and the home got another address later", false, andLater(by("buyerId", "DECLINED"), move), "DECLINED_BY_YOU", false],
  ["nobody answered in time, and the home got another address later", false, andLater(runOut, move), "EXPIRED", false],
  ["the buyer ended the chat, and the home got another address later", true, andLater(by("buyerId", "CLOSED_BY_BUYER"), move), "ENDED_BY_YOU", false],
  // The words stay what they were: nothing tells the buyer of the block.
  ["the buyer declined, and the seller blocked them later", false, andLater(by("buyerId", "DECLINED"), blocked), "DECLINED_BY_YOU", false],
  ["nobody answered in time, and the seller blocked the buyer later", false, andLater(runOut, blocked), "EXPIRED", false],
  ["the buyer ended the chat, and the seller blocked them later", true, andLater(by("buyerId", "CLOSED_BY_BUYER"), blocked), "ENDED_BY_YOU", false],
  ["the buyer declined, and blocked the seller later", false, andLater(by("buyerId", "DECLINED"), block), "DECLINED_BY_YOU", false],
  ["the buyer declined, and the seller's account was closed later", false, andLater(by("buyerId", "DECLINED"), close), "DECLINED_BY_YOU", false],
  ["nobody answered in time, and the seller's account was closed later", false, andLater(runOut, close), "EXPIRED", false],
  ["the buyer ended the chat, and the seller's account was closed later", true, andLater(by("buyerId", "CLOSED_BY_BUYER"), close), "ENDED_BY_YOU", false],
  ["the seller withdrew it", false, by("sellerId", "WITHDRAWN"), "WITHDRAWN", false],
  ["the seller ended the chat", true, by("sellerId", "CLOSED_BY_SELLER"), "ENDED_BY_OTHER", false],
  ["the seller archived the home", false, archive, "HOME_GONE", false],
  ["the seller archived the home during the chat", true, archive, "HOME_GONE", false],
  ["the home got another address", false, move, "HOME_GONE", false],
  ["the buyer blocked the seller", false, block, "BLOCKED_BY_YOU", false],
  ["the seller blocked the buyer", true, blocked, "ENDED_BY_OTHER", false],
];

/** A home with a photo and a description, as its buyer sees it while the invite waits. */
async function invited(tx: Tx) {
  const deal = await waitingDeal(tx);
  const photo = randomUUID();
  const { propertyId } = deal;
  await tx.sellerProperty.update({ data: { description: "Quiet street, big garden." }, where: { id: propertyId } });
  await tx.propertyImage.create({ data: { id: photo, propertyId, propertyIdentityVersion: 1, sortOrder: 0, storagePath: `${propertyId}/${photo}`, widths: [320] } });
  await fakeStorage.storeFile("property-images", `${propertyId}/${photo}/320.webp`, new Uint8Array([1, 2, 3]));
  const seen = async () => {
    const [page, { rows }, file] = [
      await receivedInvite(deal.buyerId, deal.inviteId), await inviteList(deal.buyerId, "BUYER", { steps: 1 }),
      await as(deal.buyerId, () => GET(new NextRequest(`http://localhost:3004/api/property-images/${photo}?w=320`), { params: Promise.resolve({ imageId: photo }) })),
    ];
    return { file: file.status, home: page.home, inList: rows[0]!.home, page };
  };
  return { deal, seen };
}

it.each(ENDINGS)("%s", (_, replied, end, reason, full) => undone(async (tx) => {
  const { deal, seen } = await invited(tx);
  if (replied) await reply(tx, deal);
  expect(await seen()).toMatchObject({ file: 200, home: { description: "Quiet street, big garden.", photos: [{}] }, inList: { photos: [{}] }, page: { full: true } });

  await end(tx, deal);
  // Whatever the seller changes afterwards is only for those who may still look at the listing.
  await tx.sellerProperty.update({ data: { description: "Now with a pool.", price: 1_300_000 }, where: { id: deal.propertyId } });
  const { file, home, inList, page } = await seen();
  expect(page).toMatchObject({ fit: [], full, state: { kind: "ended", reason } });
  if (full) {
    expect({ file, home, inList }).toMatchObject({ file: 200, home: { description: "Now with a pool.", photos: [{}], price: 1_300_000, priceAtInvite: 1_100_000, updatedAt: expect.any(String) }, inList: { photos: [{}], price: 1_300_000 } });
  } else {
    expect({ file, home, inList }).toMatchObject({ file: 404, home: { photos: [], price: 1_100_000 }, inList: { photos: [], price: 1_100_000 } });
    const text = JSON.stringify([page, inList]);
    for (const secret of ["garden", "pool", "1300000", "9999 Another", "updatedAt"]) expect(text).not.toContain(secret);
  }
}));
