import { afterEach, describe, expect, it, vi } from "vitest";
import { dayKey } from "../../lib/format";
import { suspendPerson } from "../admin/accounts";
import { admin, buyerPaper, logged, minutesAgo, told } from "../admin/fixtures.test-helper";
import { waitingCases } from "../admin/waiting";
import type { Tx } from "../core/db";
import { buyer, refusal, undone } from "../test/database";
import { approveDocument as approve, documentState, endBadge, rejectDocument } from "./badges";

/** Enough for everything the buyer of these tests looks for, unless a test says another price. */
const approveDocument = (who: string, input: Parameters<typeof approve>[1]) => approve(who, { covers: 1_200_000, ...input });

const DAY = 86_400_000;
const inDays = (days: number) => dayKey(new Date(Date.now() + days * DAY));
async function seen(tx: Tx, documentId: string) {
  return documentState(await tx.verificationDocument.findUniqueOrThrow({
    select: { badgeEvidence: { select: { id: true, status: true } }, reviewedAt: true, reviewStatus: true }, where: { id: documentId },
  }));
}
const badgesOf = (tx: Tx, buyerProfileId: string) => tx.buyerBadge.findMany({ orderBy: [{ createdAt: "asc" }, { issuedAt: "asc" }], where: { buyerProfileId } });
const active = async (tx: Tx, profileId: string) => (await badgesOf(tx, profileId)).filter(({ status }) => status === "ACTIVE");
const statusOf = async (tx: Tx, id: string) => (await tx.verificationDocument.findUniqueOrThrow({ where: { id } })).reviewStatus;

afterEach(() => vi.unstubAllEnvs());

it("is decided only where papers can be opened, and its badge ended everywhere", () => undone(async (tx) => {
  const [avery, maya] = [await admin(tx), await buyer(tx)];
  const [letter, funds] = [await buyerPaper(tx, maya), await buyerPaper(tx, maya, { type: "VERIFIED_FUNDS" })];
  await approveDocument(avery, { documentId: letter, seen: await seen(tx, letter), validUntil: inDays(20) });
  vi.stubEnv("VERCEL_ENV", "production");
  const page = { documentId: funds, seen: await seen(tx, funds) };
  expect(await refusal(tx, () => approveDocument(avery, { ...page, validUntil: inDays(20) }))).toMatchObject({ code: "UNAVAILABLE" });
  expect(await refusal(tx, () => rejectDocument(avery, { ...page, reason: "NAME" }))).toMatchObject({ code: "UNAVAILABLE" });
  await rejectDocument(avery, { documentId: letter, reason: "NOT_CONFIRMED", seen: await seen(tx, letter) });
  expect(await active(tx, maya.profileId)).toEqual([]);
}));

it("waits as long as its buyer is suspended, and a badge can be ended even then", () => undone(async (tx) => {
  const [avery, maya] = [await admin(tx), await buyer(tx)];
  const [letter, funds] = [await buyerPaper(tx, maya), await buyerPaper(tx, maya, { type: "VERIFIED_FUNDS" })];
  await approveDocument(avery, { documentId: letter, seen: await seen(tx, letter) });
  await suspendPerson(avery, { reason: "MESSAGES", userId: maya.userId });
  const page = { documentId: funds, seen: await seen(tx, funds) };
  for (const decide of [() => approveDocument(avery, page), () => rejectDocument(avery, { ...page, reason: "NAME" })]) {
    expect(await refusal(tx, decide)).toMatchObject({ code: "CONFLICT", message: "This account is suspended. Restore it first." });
  }
  await rejectDocument(avery, { documentId: letter, reason: "NOT_CONFIRMED", seen: await seen(tx, letter) });
  expect(await active(tx, maya.profileId)).toEqual([]);
}));

it("is decided by somebody else than its buyer", () => undone(async (tx) => {
  const [avery, alex] = [await buyer(tx, "Avery Quinn"), await admin(tx, "Alex Kim")];
  await tx.user.update({ data: { roles: ["BUYER", "ADMIN"] }, where: { id: avery.userId } });
  const documentId = await buyerPaper(tx, avery);
  const page = { documentId, seen: await seen(tx, documentId) };
  const own = { code: "CONFLICT", message: "This is your own. Another admin decides it." };
  for (const decide of [() => approveDocument(avery.userId, page), () => rejectDocument(avery.userId, { ...page, reason: "NAME" })]) expect(await refusal(tx, decide)).toMatchObject(own);
  await approveDocument(alex, page);
  const [{ id: badgeId }] = await active(tx, avery.profileId);
  expect(await refusal(tx, () => endBadge(avery.userId, { badgeId, reason: "ASKED" }))).toMatchObject(own);
}));

describe("a buyer's paper", () => {
  it("is approved together with its badge, until the end of that day in Los Angeles", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const documentId = await buyerPaper(tx, maya);
    await approveDocument(avery, { documentId, seen: await seen(tx, documentId), validUntil: inDays(90) });
    const [badge, ...more] = await badgesOf(tx, maya.profileId);
    expect(more).toEqual([]);
    expect(badge).toMatchObject({ badgeType: "PRE_APPROVED", evidenceDocumentId: documentId, grantedByUserId: avery, isTest: false, status: "ACTIVE" });
    expect(dayKey(badge.expiresAt!)).toBe(inDays(90));
    expect(dayKey(new Date(badge.expiresAt!.getTime() + 1_000))).toBe(inDays(91));
    expect(await statusOf(tx, documentId)).toBe("APPROVED");
    expect(await told(tx, maya.userId)).toEqual([{ body: "For homes up to $1,200,000", href: "/buyer/badges#pre-approval", title: "Pre-approved: your badge is on your profile", type: "BADGE_GRANTED" }]);
    expect(await logged(tx, documentId)).toMatchObject([{ action: "document.approved", metadata: { badge: "PRE_APPROVED", covers: 1_200_000, validUntil: inDays(90) } }]);
  }));

  it("counts for homes up to the price it is enough for, which the reviewer reads and can change", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const [letter, id] = [await buyerPaper(tx, maya), await buyerPaper(tx, maya, { type: "IDENTITY" })];
    const [first] = [{ documentId: letter, seen: await seen(tx, letter), validUntil: inDays(30) }];
    const missing = "Enter the highest price this letter is enough for.";
    expect(await refusal(tx, () => approve(avery, first))).toMatchObject({ errors: { covers: missing }, message: missing });
    expect(await approve(avery, { ...first, covers: 800_000 })).toMatchObject({ changed: false, covers: 800_000 });
    expect(await approve(avery, { ...first, covers: 800_000 })).toMatchObject({ covers: 800_000 });
    expect(await refusal(tx, () => approve(avery, { ...first, covers: 900_000 }))).toMatchObject({ code: "CONFLICT" });
    expect(await told(tx, maya.userId)).toMatchObject([{
      body: "It covers homes up to $800,000. You look for homes up to $1,200,000, so sellers don't see the badge yet.", title: "Pre-approved: approved for part of your budget",
    }]);
    // The same day, another price.
    expect(await approve(avery, { ...first, covers: 1_300_000, seen: await seen(tx, letter) })).toMatchObject({ changed: true, covers: 1_300_000, day: inDays(30) });
    // A photo ID is not about money, whatever the form says.
    await approve(avery, { covers: 5_000_000, documentId: id, seen: await seen(tx, id) });
    expect((await active(tx, maya.profileId)).map(({ badgeType, coversBudget }) => [badgeType, coversBudget && Number(coversBudget)]).sort()).toEqual([["PRE_APPROVED", 1_300_000], ["VERIFIED_IDENTITY", null]]);
  }));

  it("counts until the day it says, and never longer than its kind can", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const [id, letter, funds] = [await buyerPaper(tx, maya, { type: "IDENTITY" }), await buyerPaper(tx, maya), await buyerPaper(tx, maya, { type: "VERIFIED_FUNDS" })];
    const page = { documentId: letter, seen: await seen(tx, letter) };
    const over = "That day is over. Reject the letter as out of date.";
    expect(await refusal(tx, () => approveDocument(avery, { ...page, validUntil: inDays(-1) }))).toMatchObject({ errors: { validUntil: over }, message: over });
    expect(await approveDocument(avery, { ...page, validUntil: inDays(0) })).toMatchObject({ day: inDays(0) });
    // A passport runs for ten years, and a statement of last month says no day at all.
    expect(await approveDocument(avery, { documentId: id, seen: await seen(tx, id), validUntil: inDays(3_000) })).toMatchObject({ day: inDays(365) });
    expect(await approveDocument(avery, { documentId: funds, seen: await seen(tx, funds) })).toMatchObject({ day: inDays(90) });
    expect((await active(tx, maya.profileId)).map(({ badgeType, expiresAt }) => [badgeType, dayKey(expiresAt!)]).sort()).toEqual([
      ["PRE_APPROVED", inDays(0)], ["VERIFIED_FUNDS", inDays(90)], ["VERIFIED_IDENTITY", inDays(365)],
    ]);
  }));

  it("counts from the first time it was approved, however often that is changed", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const documentId = await buyerPaper(tx, maya, { ago: 81 * 24 * 60 });
    await approveDocument(avery, { documentId, seen: await seen(tx, documentId) });
    await tx.buyerBadge.updateMany({ data: { createdAt: minutesAgo(80 * 24 * 60) }, where: { evidenceDocumentId: documentId } });
    expect(await approveDocument(avery, { documentId, seen: await seen(tx, documentId) })).toMatchObject({ changed: true, day: inDays(10) });
    await rejectDocument(avery, { documentId, reason: "NOT_CONFIRMED", seen: await seen(tx, documentId) });
    await tx.buyerBadge.updateMany({ data: { createdAt: minutesAgo(95 * 24 * 60) }, where: { evidenceDocumentId: documentId } });
    expect(await refusal(tx, async () => approveDocument(avery, { documentId, seen: await seen(tx, documentId) }))).toMatchObject({
      message: "This letter has counted for 90 days already. The buyer has to send a current one.",
    });
  }));

  it("replaces the badge of an older one without a gap, and leaves other badges alone", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const first = await buyerPaper(tx, maya, { ago: 60 });
    const funds = await buyerPaper(tx, maya, { ago: 50, type: "VERIFIED_FUNDS" });
    for (const id of [first, funds]) await approveDocument(avery, { documentId: id, seen: await seen(tx, id), validUntil: inDays(20) });
    const second = await buyerPaper(tx, maya);
    // While the new one waits, the old badge still counts.
    expect(await active(tx, maya.profileId)).toHaveLength(2);
    await approveDocument(avery, { documentId: second, seen: await seen(tx, second), validUntil: inDays(90) });
    const now = await active(tx, maya.profileId);
    expect(now.map(({ badgeType, evidenceDocumentId }) => [badgeType, evidenceDocumentId]).sort()).toEqual([["PRE_APPROVED", second], ["VERIFIED_FUNDS", funds]]);
    expect((await badgesOf(tx, maya.profileId)).find(({ evidenceDocumentId }) => evidenceDocumentId === first)).toMatchObject({ endedReason: "Replaced by a newer document.", status: "REVOKED" });
    // The buyer hears of the new badge, not of an ending that nobody noticed.
    expect((await told(tx, maya.userId)).map(({ type }) => type)).toEqual(["BADGE_GRANTED", "BADGE_GRANTED", "BADGE_GRANTED"]);
  }));

  it("keeps the older badge when the newer paper is turned down", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const first = await buyerPaper(tx, maya, { ago: 60 });
    await approveDocument(avery, { documentId: first, seen: await seen(tx, first), validUntil: inDays(20) });
    const second = await buyerPaper(tx, maya);
    await rejectDocument(avery, { documentId: second, reason: "UNREADABLE", seen: await seen(tx, second) });
    expect(await active(tx, maya.profileId)).toMatchObject([{ evidenceDocumentId: first }]);
    expect(await told(tx, maya.userId)).toMatchObject([
      { type: "BADGE_GRANTED" }, { body: "The file can't be read. Send a sharper photo or the original PDF.", title: "Your pre-approval letter wasn't approved" },
    ]);
  }));

  it("takes the place of a badge that was only for testing", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    await tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId: maya.profileId, isTest: true } });
    const documentId = await buyerPaper(tx, maya);
    await approveDocument(avery, { documentId, seen: await seen(tx, documentId), validUntil: inDays(90) });
    expect(await active(tx, maya.profileId)).toMatchObject([{ evidenceDocumentId: documentId, isTest: false }]);
  }));

  it("is decided once: the second admin hears who was first", () => undone(async (tx) => {
    const [avery, alex, maya] = [await admin(tx), await admin(tx, "Alex Kim"), await buyer(tx)];
    const documentId = await buyerPaper(tx, maya);
    const page = await seen(tx, documentId);
    await approveDocument(avery, { documentId, seen: page, validUntil: inDays(90) });
    expect(await refusal(tx, () => approveDocument(alex, { documentId, seen: page, validUntil: inDays(30) }))).toMatchObject({ code: "CONFLICT", message: "Avery already approved this document." });
    expect(await refusal(tx, () => rejectDocument(alex, { documentId, reason: "NAME", seen: page }))).toMatchObject({ message: "Avery already approved this document." });
    expect(await active(tx, maya.profileId)).toHaveLength(1);
    expect(await logged(tx, documentId)).toHaveLength(1);
  }));

  it("gets the same answer when the browser asks a second time, and another one for another decision", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const documentId = await buyerPaper(tx, maya);
    const twice = async <T>(decide: (page: { documentId: string; seen: string }) => Promise<T>) => {
      const page = { documentId, seen: await seen(tx, documentId) };
      const first = await decide(page);
      expect(await decide(page)).toEqual(first);
      return page;
    };
    const waiting = await twice((page) => approveDocument(avery, { ...page, validUntil: inDays(9) }));
    expect(await refusal(tx, () => approveDocument(avery, { ...waiting, validUntil: inDays(30) }))).toMatchObject({ code: "CONFLICT", message: "You already approved this document." });
    await twice((page) => approveDocument(avery, { ...page, validUntil: inDays(90) }));
    const approved = await twice((page) => rejectDocument(avery, { ...page, reason: "NOT_CONFIRMED" }));
    expect(await refusal(tx, () => rejectDocument(avery, { ...approved, reason: "MISTAKE" }))).toMatchObject({ message: "You already ended this badge." });
    await twice((page) => rejectDocument(avery, { ...page, note: "Look at the date.", reason: "OTHER" }));
    expect((await logged(tx, documentId)).map(({ action }) => action)).toEqual(["document.approved", "badge.date_changed", "document.rejected"]);
    expect((await told(tx, maya.userId)).map(({ type }) => type)).toEqual(["BADGE_ENDED", "DOCUMENT_REJECTED"]);
  }));

  it("has to be looked at again when its badge has expired in the meantime", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const documentId = await buyerPaper(tx, maya);
    await approveDocument(avery, { documentId, seen: await seen(tx, documentId), validUntil: inDays(9) });
    const page = await seen(tx, documentId);
    await tx.buyerBadge.updateMany({ data: { endedAt: new Date(), status: "EXPIRED" }, where: { evidenceDocumentId: documentId } });
    expect(await refusal(tx, () => rejectDocument(avery, { documentId, reason: "MISTAKE", seen: page }))).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("changed after you opened it") });
  }));

  it("cannot be approved when a newer one is there or the buyer took it back", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const first = await buyerPaper(tx, maya, { ago: 60 });
    const page = await seen(tx, first);
    const second = await buyerPaper(tx, maya);
    expect(await refusal(tx, () => approveDocument(avery, { documentId: first, seen: page, validUntil: inDays(90) }))).toMatchObject({ message: "The buyer has sent a newer document since. Decide that one." });
    await tx.verificationDocument.update({ data: { reviewStatus: "WITHDRAWN" }, where: { id: second } });
    expect(await refusal(tx, () => approveDocument(avery, { documentId: second, seen: page, validUntil: inDays(90) }))).toMatchObject({ message: "The buyer took this document back, so there is nothing to decide." });
    await approveDocument(avery, { documentId: first, seen: page, validUntil: inDays(90) });
  }));

  it("is turned down by one of two admins who both change the reason", () => undone(async (tx) => {
    const [avery, alex, maya] = [await admin(tx), await admin(tx, "Alex Kim"), await buyer(tx)];
    const documentId = await buyerPaper(tx, maya);
    await rejectDocument(avery, { documentId, reason: "NAME", seen: await seen(tx, documentId) });
    const page = { documentId, seen: await seen(tx, documentId) };
    await rejectDocument(alex, { ...page, reason: "EXPIRED" });
    expect(await refusal(tx, () => rejectDocument(avery, { ...page, reason: "NO_AMOUNT" }))).toMatchObject({ code: "CONFLICT", message: "Alex already rejected this document." });
    // Every no that says something else is told, not only the first one, which nobody has read here.
    expect((await told(tx, maya.userId)).map(({ body }) => body)).toEqual(["The document is out of date. Send a current one."]);
  }));

  it("can be approved after all, and an approval can be taken back with its badge", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const documentId = await buyerPaper(tx, maya);
    await rejectDocument(avery, { documentId, reason: "NAME", seen: await seen(tx, documentId) });
    await approveDocument(avery, { documentId, seen: await seen(tx, documentId), validUntil: inDays(90) });
    expect(await tx.verificationDocument.findUniqueOrThrow({ where: { id: documentId } })).toMatchObject({ rejectionReason: null, reviewStatus: "APPROVED" });
    expect(await rejectDocument(avery, { documentId, note: "Ask them for a new one.", reason: "NOT_CONFIRMED", seen: await seen(tx, documentId) })).toMatchObject({ badgeEnded: true });
    const reason = "The lender or bank couldn't confirm it. Ask them for a new one.";
    expect(await active(tx, maya.profileId)).toEqual([]);
    expect(await badgesOf(tx, maya.profileId)).toMatchObject([{ endedByUserId: avery, endedReason: reason, status: "REVOKED" }]);
    expect(await tx.verificationDocument.findUniqueOrThrow({ where: { id: documentId } })).toMatchObject({ rejectionReason: reason, reviewStatus: "REJECTED" });
    // Told once, as the end of the badge.
    expect((await told(tx, maya.userId)).map(({ body, type }) => [type, body])).toEqual([["BADGE_ENDED", reason]]);
  }));

  it("can count until another day, without a second message", () => undone(async (tx) => {
    const [avery, alex, maya] = [await admin(tx), await admin(tx, "Alex Kim"), await buyer(tx)];
    const documentId = await buyerPaper(tx, maya);
    await approveDocument(avery, { documentId, seen: await seen(tx, documentId), validUntil: inDays(9) });
    expect(await refusal(tx, async () => approveDocument(alex, { documentId, seen: await seen(tx, documentId), validUntil: inDays(9) }))).toMatchObject({ message: "This document is already approved like that." });
    expect(await approveDocument(avery, { documentId, seen: await seen(tx, documentId), validUntil: inDays(90) })).toMatchObject({ changed: true });
    const [now] = await active(tx, maya.profileId);
    expect(dayKey(now.expiresAt!)).toBe(inDays(90));
    expect(await told(tx, maya.userId)).toHaveLength(1);
    expect((await logged(tx, documentId)).map(({ action }) => action)).toEqual(["document.approved", "badge.date_changed"]);
  }));

  it("is nothing an admin finds here when it belongs to a home", () => undone(async (tx) => {
    const avery = await admin(tx);
    expect(await refusal(tx, () => rejectDocument(avery, { documentId: "nothing", reason: "NAME", seen: "x" }))).toMatchObject({ code: "NOT_FOUND" });
  }));
});

describe("ending a badge", () => {
  it("also takes the paper behind it, and works once", () => undone(async (tx) => {
    const [avery, alex, maya] = [await admin(tx), await admin(tx, "Alex Kim"), await buyer(tx)];
    const documentId = await buyerPaper(tx, maya);
    await approveDocument(avery, { documentId, seen: await seen(tx, documentId), validUntil: inDays(90) });
    const [{ id: badgeId }] = await active(tx, maya.profileId);
    for (let times = 0; times < 2; times += 1) expect(await endBadge(avery, { badgeId, reason: "ASKED" })).toEqual({ badge: "Pre-approved", name: "Maya Rivera" });
    expect(await statusOf(tx, documentId)).toBe("REJECTED");
    expect(await logged(tx, badgeId)).toHaveLength(1);
    expect(await refusal(tx, () => endBadge(avery, { badgeId, reason: "MISTAKE" }))).toMatchObject({ message: "You already ended this badge." });
    expect(await refusal(tx, () => endBadge(alex, { badgeId, reason: "MISTAKE" }))).toMatchObject({ code: "CONFLICT", message: "Avery already ended this badge." });
    expect((await told(tx, maya.userId)).at(-1)).toMatchObject({ body: "You asked us to remove it.", type: "BADGE_ENDED" });
  }));

  it("that was given by mistake puts its paper back on the desk, and the buyer has nothing to send", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const documentId = await buyerPaper(tx, maya);
    const end = { documentId, reason: "MISTAKE" };
    await approveDocument(avery, { documentId, seen: await seen(tx, documentId) });
    expect(await rejectDocument(avery, { ...end, seen: await seen(tx, documentId) })).toMatchObject({ badgeEnded: true });
    expect(await active(tx, maya.profileId)).toEqual([]);
    expect(await tx.verificationDocument.findUniqueOrThrow({ where: { id: documentId } })).toMatchObject({ rejectionReason: null, reviewedAt: null, reviewedByUserId: null, reviewStatus: "PENDING" });
    expect((await waitingCases("documents")).map(({ id }) => id)).toContain(documentId);
    expect((await told(tx, maya.userId)).at(-1)).toMatchObject({ body: "It was approved by mistake. We're looking at it again.", title: "Pre-approved: your badge has ended" });
    // From the person's page it is the same.
    await approveDocument(avery, { documentId, seen: await seen(tx, documentId) });
    const [{ id: badgeId }] = await active(tx, maya.profileId);
    await endBadge(avery, { badgeId, reason: "MISTAKE" });
    expect(await statusOf(tx, documentId)).toBe("PENDING");
  }));

  it("needs another reason when the buyer has sent a newer paper since: nobody would look at the older one again", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const older = await buyerPaper(tx, maya, { ago: 60, type: "IDENTITY" });
    await approveDocument(avery, { documentId: older, seen: await seen(tx, older) });
    const newer = await buyerPaper(tx, maya, { ago: 5, type: "IDENTITY" });
    await rejectDocument(avery, { documentId: newer, reason: "NAME", seen: await seen(tx, newer) });
    const [{ id: badgeId }] = await active(tx, maya.profileId);
    for (const end of [async () => rejectDocument(avery, { documentId: older, reason: "MISTAKE", seen: await seen(tx, older) }), () => endBadge(avery, { badgeId, reason: "MISTAKE" })]) {
      expect(await refusal(tx, end)).toMatchObject({ code: "CONFLICT", message: "The buyer has sent a newer document since. Choose another reason." });
    }
    expect([await statusOf(tx, older), (await active(tx, maya.profileId)).length]).toEqual(["APPROVED", 1]);

    // One that the buyer has taken back is none.
    await tx.verificationDocument.update({ data: { reviewStatus: "WITHDRAWN" }, where: { id: newer } });
    await endBadge(avery, { badgeId, reason: "MISTAKE" });
    expect((await waitingCases("documents")).map(({ id }) => id)).toContain(older);
  }));

  it("works without a paper, and not on one that has expired", () => undone(async (tx) => {
    const [avery, maya] = [await admin(tx), await buyer(tx)];
    const plain = await tx.buyerBadge.create({ data: { badgeType: "VERIFIED_FUNDS", buyerProfileId: maya.profileId } });
    // There is nothing to look at once more.
    expect(await refusal(tx, () => endBadge(avery, { badgeId: plain.id, reason: "MISTAKE" }))).toMatchObject({ code: "CONFLICT" });
    await endBadge(avery, { badgeId: plain.id, reason: "NOT_CONFIRMED" });
    expect(await active(tx, maya.profileId)).toEqual([]);
    const expired = await tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId: maya.profileId, endedAt: minutesAgo(5), status: "EXPIRED" } });
    expect(await refusal(tx, () => endBadge(avery, { badgeId: expired.id, reason: "MISTAKE" }))).toMatchObject({ message: "This badge has expired already." });
  }));
});
