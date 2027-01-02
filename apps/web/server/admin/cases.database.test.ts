import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { acceptDeal, lockMyDeal } from "../deals/deals";
import { buyer, inDays, person, seller, undone, waitingDeal, write } from "../test/database";
import { approveDocument, rejectDocument } from "../verification/badges";
import { documentCase } from "../verification/document-case";
import { homeCase } from "../verification/home-case";
import { approveHome, rejectHome } from "../verification/homes";
import { closeAccount, suspendPerson } from "./accounts";
import { admin, buyerPaper, homePaper, minutesAgo, openReport, reportedMessage, reportedPage, sentHome } from "./fixtures.test-helper";
import { personPage } from "./person";
import { reportCase } from "./report-case";
import { dismissReport } from "./reports";


describe("the case of a home", () => {
  it("has what the papers must show, and a state that a decision accepts", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { addressPaper, homeId, idPaper } = await sentHome(tx, nora, { addressLine1: "12 Oak Street", addressLine2: "Unit 4", ago: 90, city: "Burbank", zip: "91505" });
    const found = (await homeCase(homeId, avery))!;
    expect(found).toMatchObject({
      address: "12 Oak Street, Unit 4, Burbank, CA 91505", archived: false, decisions: [], mine: false,
      owner: { access: "APPROVED", homes: 1, known: { open: 0, reports: 0, suspendedBefore: false }, name: "Nora Ellison", suspended: false },
      papers: { address: { id: addressPaper, kind: "PDF", status: "PENDING" }, photoId: { id: idPaper } }, rival: null, status: "PENDING", unfinished: { chats: 0, invites: 0 },
    });
    await approveHome(avery, { propertyId: homeId, seen: found.seen });
    expect(await homeCase(homeId, avery)).toMatchObject({ decisions: [{ by: "Avery Quinn", forOldAddress: false, papers: [], reason: null, what: "APPROVED" }], status: "APPROVED" });
  }));

  it("keeps its history when the address changes, and names whoever has the same one", () => undone(async (tx) => {
    const [avery, nora, sam] = [await admin(tx), await seller(tx), await seller(tx, "Sam Ortiz")];
    const first = await sentHome(tx, nora, { addressLine1: "12 Oak Street", zip: "91505" });
    await rejectHome(avery, { propertyId: first.homeId, reason: "PAPER_OLD", seen: (await homeCase(first.homeId, avery))!.seen });
    await tx.sellerProperty.update({ data: { addressLine1: "14 Oak Street" }, where: { id: first.homeId } });
    expect(await homeCase(first.homeId, avery)).toMatchObject({
      attestedAt: null, decisions: [{
        forOldAddress: true, papers: expect.arrayContaining([{ id: first.addressPaper, label: "Tax bill or deed" }]), reason: expect.stringContaining("too old"), what: "REJECTED",
      }], papers: { address: null, photoId: null },
      status: "NOT_SUBMITTED",
    });
    const second = await sentHome(tx, sam, { addressLine1: "14 oak street", zip: "91505" });
    // Somebody who only typed an address claims nothing yet.
    expect((await homeCase(second.homeId, avery))!.rival).toBeNull();
    await approveHome(avery, { propertyId: second.homeId, seen: (await homeCase(second.homeId, avery))!.seen });
    expect((await homeCase(first.homeId, avery))!.rival).toEqual({ href: `/admin/homes/${second.homeId}`, owner: "Sam Ortiz", verified: true });
  }));

  it("says so on both when two accounts wait with the same address", () => undone(async (tx) => {
    const [avery, nora, sam] = [await admin(tx), await seller(tx), await seller(tx, "Sam Ortiz")];
    const [noras, sams] = [await sentHome(tx, nora, { addressLine1: "14 Oak Street", zip: "91505" }), await sentHome(tx, sam, { addressLine1: "14 oak street", zip: "91505" })];
    expect((await homeCase(noras.homeId, avery))!.rival).toEqual({ href: `/admin/homes/${sams.homeId}`, owner: "Sam Ortiz", verified: false });
    expect((await homeCase(sams.homeId, avery))!.rival).toEqual({ href: `/admin/homes/${noras.homeId}`, owner: "Nora Ellison", verified: false });
  }));

  it("tells an approval that was taken back from one that was ours to undo", () => undone(async (tx) => {
    const [avery, nora] = [await admin(tx), await seller(tx)];
    const { homeId } = await sentHome(tx, nora);
    const state = async () => ({ propertyId: homeId, seen: (await homeCase(homeId, avery))!.seen });
    await approveHome(avery, await state());
    await rejectHome(avery, { reason: "MISTAKE", ...await state() });
    await approveHome(avery, await state());
    await rejectHome(avery, { reason: "NEW_OWNER", ...await state() });
    expect((await homeCase(homeId, avery))!.decisions.map(({ what }) => what)).toEqual(["TAKEN_BACK", "APPROVED", "REOPENED", "APPROVED"]);
  }));
});

describe("the case of a buyer's paper", () => {
  it("has the profile it belongs to, the badge it would replace and the last day it can count", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const old = await buyerPaper(tx, maya, { ago: 600 });
    await approveDocument(avery, { covers: 500_000, documentId: old, seen: (await documentCase(old, avery))!.seen, validUntil: inDays(20) });
    const paper = await buyerPaper(tx, maya, { ago: 5 });
    const found = (await documentCase(paper, avery))!;
    expect(found).toMatchObject({
      badge: null, decided: null, earlier: { list: [{ id: old, status: "APPROVED" }], more: 0 }, ended: null, longest: inDays(90), mine: false, newer: null,
      older: { isTest: false, type: "PRE_APPROVED" }, owner: { name: "Maya Rivera", suspended: false }, paper: { id: paper, status: "PENDING" },
      profile: { wishes: { budgetMax: 1_200_000 } }, rule: { badge: "PRE_APPROVED" },
    });
    expect((await documentCase(old, avery))!.newer).toEqual({ href: `/admin/documents/${paper}` });
    await approveDocument(avery, { covers: 900_000, documentId: paper, seen: found.seen, validUntil: inDays(30) });
    expect(await documentCase(paper, avery)).toMatchObject({ badge: { covers: 900_000, day: inDays(30) }, decided: { by: "Avery Quinn" }, ended: null, older: null });
    // The one it took the place of says since when it no longer counts.
    expect(await documentCase(old, avery)).toMatchObject({ badge: null, ended: { at: expect.any(String) } });
  }));

  it("shows the newest five others and counts the rest", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const paper = await buyerPaper(tx, maya);
    for (let index = 0; index < 7; index += 1) await buyerPaper(tx, maya, { ago: 100 + index, status: "REJECTED" });
    await buyerPaper(tx, maya, { status: "WITHDRAWN" });
    const { list, more } = (await documentCase(paper, avery))!.earlier;
    expect([list.length, more]).toEqual([5, 2]);
  }));

  it("says why it was rejected, and is not there for papers about homes", () => undone(async (tx) => {
    const [avery, maya, nora] = [await admin(tx), await buyer(tx), await seller(tx)];
    const paper = await buyerPaper(tx, maya, { type: "IDENTITY" });
    await rejectDocument(avery, { documentId: paper, note: "Send both sides.", reason: "UNREADABLE", seen: (await documentCase(paper, avery))!.seen });
    expect(await documentCase(paper, avery)).toMatchObject({ paper: { reason: "The file can't be read. Send a sharper photo or the original PDF. Send both sides.", status: "REJECTED" } });
    const { homeId, idPaper } = await sentHome(tx, nora);
    expect(await documentCase(idPaper, avery)).toBeNull();
    expect(await documentCase(await homePaper(tx, { homeId, sellerId: nora }, "PROPERTY_ADDRESS_PROOF"), avery)).toBeNull();
  }));
});

describe("the case of a report", () => {
  it("shows what people wrote around the message, and earlier reports about the person", () => undone(async (tx) => {
    const avery = await admin(tx);
    const deal = await waitingDeal(tx);
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    await write(tx, deal.conversationId, deal.buyerId, "May I see it on Saturday?");
    const first = await reportedMessage(tx, deal, { ago: 60, body: "Only if you wire me $500", category: "OFF_PLATFORM_PAYMENT_REQUEST" });
    const { reportId } = await reportedMessage(tx, deal, { body: "Then it is gone", category: "OTHER" });
    const found = await openReport(reportId, avery);
    expect(found).toMatchObject({
      category: "Something else", chat: { canEnd: true, earlierMessages: 0 }, decided: null, hidden: false, page: null,
      reported: { name: "Nora Ellison", side: "Seller", suspended: false, suspendedBefore: false }, reporter: { name: "Maya Rivera", side: "Buyer" }, status: "OPEN",
      unfinished: { chats: 1, invites: 0 },
    });
    // What LiberDoor wrote itself, here that the invite was accepted, is nobody's message.
    expect(found.chat!.lines.map(({ body, by, reported }) => [by, body, reported])).toEqual([
      ["REPORTED", "Hello.", false], ["REPORTER", "May I see it on Saturday?", false], ["REPORTED", "Only if you wire me $500", false], ["REPORTED", "Then it is gone", true],
    ]);
    expect(Math.abs(Date.parse(found.chat!.lines.at(-1)!.at) - Date.now())).toBeLessThan(60_000);
    expect(found.earlier).toMatchObject({ list: [{ by: "Maya Rivera", category: "Asks for payment outside LiberDoor", decided: null, id: first.reportId, status: "OPEN" }], more: 0 });
    await dismissReport(avery, { reason: "WITHIN_RULES", reportId, seen: found.seen });
    expect(await reportCase(reportId, avery)).toMatchObject({ decided: { by: "Avery Quinn", words: "Nothing in it goes against our rules." }, status: "DISMISSED" });
    expect((await openReport(first.reportId, avery)).earlier.list).toMatchObject([{ decided: { by: "Avery Quinn", words: "Nothing in it goes against our rules." } }]);
  }));

  it("counts the messages from before the ones it shows", () => undone(async (tx) => {
    const [avery, deal] = [await admin(tx), await waitingDeal(tx)];
    await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
    for (let index = 0; index < 12; index += 1) {
      await tx.message.create({ data: {
        body: `Line ${index}`, clientMessageId: randomUUID(), conversationId: deal.conversationId, createdAt: minutesAgo(60 - index), kind: "FREE_TEXT",
        senderUserId: index % 2 ? deal.sellerId : deal.buyerId,
      } });
    }
    const { reportId } = await reportedMessage(tx, deal);
    const { earlierMessages, lines } = (await openReport(reportId, avery)).chat!;
    expect(lines.map(({ body }) => body)).toEqual([...Array.from({ length: 6 }, (_, index) => `Line ${index + 6}`), "Pay me outside of LiberDoor"]);
    expect(earlierMessages).toBe(7); // "Hello." and the first six lines
  }));

  it("shows what a buyer's page said when it was reported, and what the buyer has changed since", () => undone(async (tx) => {
    const [avery, deal] = [await admin(tx), await waitingDeal(tx)];
    await tx.buyerProfile.update({ data: { bio: "Call me at 310-555-0142." }, where: { id: deal.profileId } });
    const reportId = await reportedPage(tx, deal, { category: "FRAUD_OR_SCAM", details: "The same words as on three other pages." });
    const found = await openReport(reportId, avery);
    expect(found).toMatchObject({
      category: "Not a real buyer, or a scam", chat: null, details: "The same words as on three other pages.", hidden: false,
      page: { changes: [], facts: { bio: "Call me at 310-555-0142." }, unfinished: { chats: 0, invites: 1 } },
      reported: { name: "Maya Rivera", side: "Buyer" }, reporter: { name: "Nora Ellison", side: "Seller" }, status: "OPEN",
    });
    await tx.buyerProfile.update({ data: { bio: "I look for a quiet street." }, where: { id: deal.profileId } });
    expect((await openReport(reportId, avery)).page!.changes).toEqual([{ before: "Call me at 310-555-0142.", key: "bio", label: "Text", now: "I look for a quiet street." }]);
    // Beside a report about a message each keeps its own words for what is wrong.
    const theo = await seller(tx, "Theo Marsh");
    const other = await reportedPage(tx, { profileId: deal.profileId, sellerId: theo }, { category: "SPAM" });
    expect((await openReport(other, avery)).earlier.list).toMatchObject([{ by: "Nora Ellison", category: "Not a real buyer, or a scam", id: reportId }]);
  }));
});

it("says that a case is the admin's own as long as another one can decide it", () => undone(async (tx) => {
  await admin(tx, "Alex Kim");
  const avery = await admin(tx);
  await tx.user.update({ data: { roles: ["BUYER", "SELLER", "ADMIN"] }, where: { id: avery } });
  const { homeId } = await sentHome(tx, avery);
  const { id: profileId } = await tx.buyerProfile.create({ data: { userId: avery }, select: { id: true } });
  const paper = await buyerPaper(tx, { profileId, userId: avery });
  expect([(await homeCase(homeId, avery))!.mine, (await documentCase(paper, avery))!.mine]).toEqual([true, true]);
}));

it("tells whoever decides that somebody was suspended before, and how often they were reported", () => undone(async (tx) => {
  const [avery, deal] = [await admin(tx), await waitingDeal(tx)];
  const { homeId } = await sentHome(tx, deal.sellerId);
  await acceptDeal(tx, await lockMyDeal(tx, deal.buyerId, deal));
  const reports = [await reportedMessage(tx, deal), await reportedMessage(tx, deal, { body: "Now" })];
  await dismissReport(avery, { reason: "WITHIN_RULES", reportId: reports[0]!.reportId, seen: (await openReport(reports[0]!.reportId, avery)).seen });
  const known = async () => (await homeCase(homeId, avery))!.owner.known;
  expect(await known()).toEqual({ open: 1, reports: 1, sameName: false, suspendedBefore: false });
  await suspendPerson(avery, { reason: "MESSAGES", userId: deal.sellerId });
  // That it is so now stands on the page already.
  expect(await known()).toEqual({ open: 1, reports: 1, sameName: false, suspendedBefore: false });
  await tx.user.update({ data: { status: "ACTIVE", suspendedAt: null }, where: { id: deal.sellerId } });
  expect(await known()).toEqual({ open: 1, reports: 1, sameName: false, suspendedBefore: true });
  // Leaving afterwards does not hide it.
  await closeAccount(deal.sellerId);
  expect(await known()).toEqual({ open: 1, reports: 1, sameName: false, suspendedBefore: true });
  // An admin does not learn from a case of their own that somebody reported them.
  expect((await homeCase(homeId, deal.sellerId))!.owner.known).toEqual({ open: 0, reports: 0, sameName: false, suspendedBefore: false });
  expect((await personPage(deal.sellerId, deal.sellerId))!.known).toEqual({ open: 0, reports: 0, sameName: false, suspendedBefore: false });
}));

it("finds nothing for ids that are not there", () => undone(async (tx) => {
  const id = await person(tx, ["BUYER"]);
  expect([await homeCase(id, id), await documentCase(id, id), await reportCase(id, id)]).toEqual([null, null, null]);
}));
