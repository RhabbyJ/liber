import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { audit } from "../audit";
import { acceptDeal, lockMyDeal } from "../deals/deals";
import { buyer, home, person, seller, undone, waitingDeal } from "../test/database";
import { approveDocument } from "../verification/badges";
import { documentCase } from "../verification/document-case";
import { addAdmin, approveSeller, hideProfile, showProfile, suspendPerson } from "./accounts";
import { admin, buyerPaper, minutesAgo, reportedMessage, reportedPage, testingOn } from "./fixtures.test-helper";
import { personPage } from "./person";

afterEach(() => vi.unstubAllEnvs());

it("shows a seller's access, homes, invites and what is reported about them", () => undone(async (tx) => {
  const [avery, deal] = [await admin(tx), await waitingDeal(tx)];
  await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
  await reportedMessage(tx, deal);
  await home(tx, deal.sellerId, { addressLine1: null, city: "Burbank" });
  const found = (await personPage(deal.sellerId, avery))!;
  expect(found).toMatchObject({
    admin: false, buyer: null, known: { reports: 1, suspendedBefore: false }, mine: false, name: "Nora Ellison", person: { name: "Nora Ellison" },
    reports: { about: { list: [{ category: "Fraud or a scam", other: "Maya Rivera", outcome: null, state: "OPEN" }], more: 0 }, by: { list: [], more: 0 } },
    seller: { access: { status: "APPROVED" }, homes: { more: 0 }, invites: { answered: 1, sent: 1 }, since: null, unfinished: { chats: 1, invites: 0 } },
    signIn: null, suspended: null, unfinished: { chats: 1, invites: 0 },
  });
  expect(found.seller!.homes.list.map(({ status }) => status.kind)).toEqual(expect.arrayContaining(["READY"]));
  expect(found.seller!.homes.list).toHaveLength(2);
  expect(await personPage(deal.buyerId, avery)).toMatchObject({
    buyer: { invites: { answered: 1, got: 1 }, status: "ACTIVE", unfinished: { chats: 1, invites: 0 } }, reports: { about: { list: [] }, by: { list: [{ other: "Nora Ellison" }] } }, seller: null,
  });
}));

it("says what is wrong with a page in the words sellers choose from, for both of them", () => undone(async (tx) => {
  const [avery, deal, maya] = [await admin(tx), await waitingDeal(tx), await buyer(tx, "Maya Lane")];
  await reportedPage(tx, { profileId: maya.profileId, sellerId: deal.sellerId });
  const list = (other: string) => ({ list: [{ category: "Contact details or ads in the text", other, outcome: null, state: "OPEN" }], more: 0 });
  expect(await personPage(maya.userId, avery)).toMatchObject({ known: { reports: 1 }, reports: { about: list("Nora Ellison"), by: { list: [] } } });
  expect(await personPage(deal.sellerId, avery)).toMatchObject({ known: { reports: 0 }, reports: { about: { list: [] }, by: list("Maya Lane") } });
}));

it("names other accounts with the same name, and the newest email that did not arrive", () => undone(async (tx) => {
  const [avery, first, buying, second] = [await admin(tx), await seller(tx, "Tess Twin"), await person(tx, ["BUYER"], "tess twin"), await person(tx, ["SELLER"], "Una Twin")];
  const { email } = await tx.user.findUniqueOrThrow({ where: { id: buying } });
  const page = async (id: string) => (await personPage(id, avery))!;
  expect((await page(first)).twins).toEqual([{ email, href: `/admin/people/${buying}`, shut: false }]);
  expect([(await page(second)).twins, (await page(first)).lostMail]).toEqual([[], null]);
  // Whoever was shut out comes back with another account and another spelling, and the ID still says who it is.
  await suspendPerson(avery, { reason: "MESSAGES", userId: first });
  const again = await person(tx, ["BUYER"], "T. Smith");
  await tx.identityCheck.create({ data: { amountCents: 0, expiresAt: new Date(Date.now() + 1e9), nameOnId: "TÉSS TWIN", paidAt: new Date(), status: "VERIFIED", userId: again, verifiedAt: new Date() } });
  expect(await page(again)).toMatchObject({ known: { sameName: true, suspendedBefore: false }, twins: [{ href: `/admin/people/${first}`, shut: true }, { shut: false }] });
  expect((await page(second)).known.sameName).toBe(false);
  await tx.emailOutbox.create({ data: { idempotencyKey: randomUUID(), kind: "WELCOME", lastError: "Resend: No such address.", status: "FAILED", userId: first } });
  expect((await page(first)).lostMail).toMatchObject({ reason: "Resend: No such address." });
  expect((await page(second)).lostMail).toBeNull();
}));

it("gives states that the decisions accept, and says who decided what and why", () => undone(async (tx) => {
  const [avery, deal, asking] = [await admin(tx), await waitingDeal(tx), await person(tx, ["SELLER"], "Paul Pending")];
  await tx.sellerAccess.deleteMany({ where: { userId: asking } });
  const request = (await personPage(asking, avery))!;
  expect(request.seller).toMatchObject({ access: { by: null, status: "PENDING" }, homes: { list: [], more: 0 }, seen: "NONE" });
  await approveSeller(avery, { seen: request.seller!.seen, userId: asking });
  expect((await personPage(asking, avery))!.seller!.access).toMatchObject({ by: "Avery Quinn", status: "APPROVED" });

  const maya = (await personPage(deal.buyerId, avery))!;
  await hideProfile(avery, { buyerProfileId: deal.profileId, reason: "CONTACT_DETAILS", seen: maya.buyer!.seen });
  const hidden = (await personPage(deal.buyerId, avery))!.buyer!;
  expect(hidden.hidden).toMatchObject({ by: "Avery Quinn", changedAt: null, reason: "Your text has contact details in it. Take them out." });
  await tx.buyerProfile.update({ data: { lastRefreshedAt: new Date(Date.now() + 1_000) }, where: { id: deal.profileId } });
  expect((await personPage(deal.buyerId, avery))!.buyer!.hidden!.changedAt).not.toBeNull();

  await suspendPerson(avery, { reason: "MESSAGES", userId: deal.buyerId });
  expect(await personPage(deal.buyerId, avery)).toMatchObject({ signIn: { failed: false, givenUp: false }, suspended: { by: "Avery Quinn", reason: "Messages that go against our rules." }, unfinished: { chats: 0, invites: 0 } });
}));

it("shows what a buyer has changed since the profile was hidden, or was kept hidden", () => undone(async (tx) => {
  const [avery, { buyerId, profileId }] = [await admin(tx), await waitingDeal(tx)];
  const state = async () => (await personPage(buyerId, avery))!.buyer!;
  const change = async (data: { bio?: string; budgetMax?: number }, seconds: number) => {
    await tx.buyerProfile.update({ data: { ...data, lastRefreshedAt: new Date(Date.now() + seconds * 1_000) }, where: { id: profileId } });
  };
  await change({ bio: "Call me at 310-555-0142.", budgetMax: 1_250_000 }, 0);
  await hideProfile(avery, { buyerProfileId: profileId, reason: "CONTACT_DETAILS", seen: (await state()).seen });
  expect((await state()).hidden).toMatchObject({ changedAt: null, changes: null });

  await change({ bio: "We are four, and a dog." }, 5);
  expect((await state()).hidden!.changes).toEqual([{ before: "Call me at 310-555-0142.", key: "bio", label: "Text", now: "We are four, and a dog." }]);
  await change({ bio: "Call me at 310-555-0142." }, 6);
  expect((await state()).hidden!.changes).toEqual([]);

  // From the last decision on.
  await hideProfile(avery, { buyerProfileId: profileId, reason: "CONTACT_DETAILS", seen: (await state()).seen });
  await tx.buyerProfile.update({ data: { hiddenAt: new Date(), lastRefreshedAt: new Date(Date.now() + 9_000) }, where: { id: profileId } });
  await change({ budgetMax: 1_000_000 }, 10);
  expect((await state()).hidden!.changes).toMatchObject([{ before: "Up to $1,250,000", key: "budget", now: "Up to $1,000,000" }]);

  await showProfile(avery, { buyerProfileId: profileId, seen: (await state()).seen });
  expect((await state()).hidden).toBeNull();
}));

it("lists badges that count and papers by kind, without what was taken back", () => undone(async (tx) => {
  const [avery, { buyerId: userId, profileId }] = [await admin(tx), await waitingDeal(tx)];
  const letter = await buyerPaper(tx, { profileId, userId }, { ago: 5 });
  await buyerPaper(tx, { profileId, userId }, { ago: 10, status: "WITHDRAWN", type: "IDENTITY" });
  const badge = { buyerProfileId: profileId, grantedAt: minutesAgo(10) };
  await tx.buyerBadge.createMany({
    data: [
      { ...badge, badgeType: "VERIFIED_FUNDS", expiresAt: minutesAgo(-60) }, { ...badge, badgeType: "VERIFIED_IDENTITY", expiresAt: minutesAgo(1) },
      { ...badge, badgeType: "PRE_APPROVED", isTest: true },
    ],
  });
  const { buyer } = (await personPage(userId, avery))!;
  expect(buyer!.papers).toMatchObject({ list: [{ href: `/admin/documents/${letter}`, label: "Pre-approval letter", status: "PENDING" }], more: 0 });
  // Without a paper behind it, it can't be ended "by mistake": there is nothing to look at again.
  expect(buyer!.badges).toMatchObject([{ again: false, type: "VERIFIED_FUNDS" }]);
}));

it("offers to look at the paper behind a badge again only while the buyer has sent no newer one", () => undone(async (tx) => {
  const [avery, { buyerId: userId, profileId }] = [await admin(tx), await waitingDeal(tx)];
  const paper = { profileId, userId };
  const documentId = await buyerPaper(tx, paper, { ago: 60 });
  await approveDocument(avery, { covers: 900_000, documentId, seen: (await documentCase(documentId, avery))!.seen });
  const badges = async () => (await personPage(userId, avery))!.buyer!.badges;
  expect(await badges()).toMatchObject([{ again: true, type: "PRE_APPROVED" }]);
  await buyerPaper(tx, paper, { ago: 9, status: "WITHDRAWN" });
  await buyerPaper(tx, paper, { ago: 9, type: "IDENTITY" });
  expect(await badges()).toMatchObject([{ again: true }]);
  await buyerPaper(tx, paper, { ago: 5, status: "REJECTED" });
  expect(await badges()).toMatchObject([{ again: false }]);
}));

it("says where the ID check stands, and never more about the ID than the name on it", () => undone(async (tx) => {
  const [avery, { buyerId: userId, profileId }] = [await admin(tx), await waitingDeal(tx)];
  const says = async () => (await personPage(userId, avery))!.idCheck;
  expect(await says()).toBeNull(); // nobody is asked for one
  for (const [name, value] of [["STRIPE_SECRET_KEY", "placeholder"], ["STRIPE_WEBHOOK_SECRET", "placeholder"]]) vi.stubEnv(name!, value!);
  expect(await says()).toEqual({ isDone: false, more: null, payment: null, text: "Not begun" });
  await tx.buyerBadge.create({ data: { badgeType: "VERIFIED_IDENTITY", buyerProfileId: profileId } });
  expect(await says()).toMatchObject({ isDone: true, text: "Photo ID approved" });
  await tx.buyerBadge.updateMany({ data: { endedAt: new Date(), status: "REVOKED" }, where: { buyerProfileId: profileId } });

  const { id } = await tx.identityCheck.create({ data: { amountCents: 1_900, userId } });
  expect(await says()).toMatchObject({ text: "Not begun" }); // only the page to pay was opened
  const is = async (data: Parameters<Tx["identityCheck"]["update"]>[0]["data"]) => {
    await tx.identityCheck.update({ data, where: { id } });
    return says();
  };
  expect(await is({ paidAt: new Date("2026-12-31T20:00:00Z"), paymentIntentId: "pi_x", status: "PAID" })).toMatchObject({
    isDone: false, payment: { href: "https://dashboard.stripe.com/test/payments/pi_x", text: "$19 on Dec\u00a031,\u00a02026" }, text: "Not done yet",
  });
  expect(await is({ problem: "document_expired", status: "FAILED" })).toMatchObject({ more: "They read: That ID has expired. Use one that is still valid.", text: "Didn't work" });
  const checked = { expiresAt: new Date("2099-12-31T20:00:00Z"), nameOnId: "MAYA STONE", verifiedAt: new Date() };
  expect(await is({ ...checked, problem: null, status: "OTHER_NAME" })).toMatchObject({ isDone: false, more: "The ID says MAYA STONE.", text: "Another name" });
  expect(await is({ status: "VERIFIED" })).toMatchObject({ isDone: true, more: null, text: "Verified until Dec\u00a031,\u00a02099" });
  expect(await is({ status: "REFUNDED" })).toMatchObject({ isDone: false, text: "Refunded" });
}));

it("waits for an admin only when there is something to decide", () => undone(async (tx) => {
  const [avery, userId] = [await admin(tx), await person(tx, ["SELLER"])];
  const since = async () => (await personPage(userId, avery))!.seller!.since;
  await tx.sellerAccess.upsert({ create: { status: "PENDING", userId }, update: { status: "PENDING" }, where: { userId } });
  expect(await since()).toBeNull(); // their first verified home gives them the access
  await tx.sellerAccess.update({ data: { reason: "x", reviewedAt: new Date() }, where: { userId } });
  expect(await since()).not.toBeNull();
}));

it("does not show an admin who reported them", () => undone(async (tx) => {
  const [avery, deal] = [await admin(tx), await waitingDeal(tx)];
  await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
  await reportedMessage(tx, deal);
  await tx.user.update({ data: { roles: ["SELLER", "ADMIN"] }, where: { id: deal.sellerId } });
  const none = { list: [], more: 0 };
  for (const id of [deal.sellerId, deal.buyerId]) expect((await personPage(id, deal.sellerId))!.reports).toEqual({ about: none, by: none });
  expect((await personPage(deal.sellerId, avery))!.reports.about.list).toHaveLength(1);
  // Nor do they decide about themselves.
  expect([(await personPage(deal.sellerId, deal.sellerId))!.mine, (await personPage(deal.sellerId, avery))!.mine]).toEqual([true, false]);
}));

it("counts what is not on the page any more", () => undone(async (tx) => {
  const [avery, { buyerId: userId, profileId, sellerId }] = [await admin(tx), await waitingDeal(tx)];
  for (let index = 0; index < 23; index += 1) await buyerPaper(tx, { profileId, userId }, { ago: index, status: "REJECTED" });
  for (let index = 0; index < 30; index += 1) await home(tx, sellerId);
  const [maya, nora] = [(await personPage(userId, avery))!, (await personPage(sellerId, avery))!];
  expect([maya.buyer!.papers.list.length, maya.buyer!.papers.more, nora.seller!.homes.list.length, nora.seller!.homes.more]).toEqual([20, 3, 30, 1]);
}));

it("says who is an admin only because of testing mode, until somebody decides that they stay one", () => undone(async (tx) => {
  const [avery, robin] = [await admin(tx), await admin(tx, "Robin Reed")];
  await audit(tx, { action: "testing_mode.access_granted", actorId: robin, target: { id: robin, type: "user" } });
  await tx.adminAuditLog.updateMany({ data: { createdAt: minutesAgo(60) }, where: { targetId: robin } });
  const about = async (id: string) => { const { admin: isAdmin, adminFromTesting } = (await personPage(id, avery))!; return [isAdmin, adminFromTesting]; };
  expect([await about(avery), await about(robin)]).toEqual([[true, false], [true, true]]);
  testingOn();
  expect(await about(robin)).toEqual([true, false]);
  vi.unstubAllEnvs();
  await addAdmin(avery, robin);
  expect(await about(robin)).toEqual([true, false]);
}));

it("finds nobody for an id that is not there", async () => {
  const nobody = "00000000-0000-4000-8000-000000000000";
  expect([await personPage(nobody, nobody), await personPage("history", nobody)]).toEqual([null, null]);
});
