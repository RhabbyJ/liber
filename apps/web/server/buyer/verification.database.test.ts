import type { Prisma } from "@liber/db";
import { refresh } from "next/cache";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "../../lib/action-result";
import type { Tx } from "../core/db";
import { as, buyer, form, home, person, seller, undone } from "../test/database";
import { buyerFacts, buyerSelect } from "../buyers/facts";
import { giveMyselfTestBadge, saveMoney, withdraw } from "./actions";
import { verification } from "./verification";

afterEach(() => { vi.unstubAllEnvs(); });

const days = (count: number) => new Date(Date.now() + count * 86_400_000);
let files = 0;

type Facts = Omit<Prisma.VerificationDocumentUncheckedCreateInput, "documentType" | "storagePath" | "userId">;
async function paper(tx: Tx, { profileId, userId }: Buyer, facts: Facts = {}, documentType: "IDENTITY" | "PRE_APPROVAL" | "VERIFIED_FUNDS" = "PRE_APPROVAL") {
  files += 1;
  const { id } = await tx.verificationDocument.create({
    data: { buyerProfileId: profileId, documentType, originalFilename: "letter.pdf", storagePath: `${userId}/${files}.pdf`, uploadedAt: days(files / 10_000 - 1), uploadedByUserId: userId, userId, ...facts },
    select: { id: true },
  });
  return id;
}
type Buyer = { profileId: string; userId: string };
async function badge(tx: Tx, { profileId }: Buyer, facts: Partial<Prisma.BuyerBadgeUncheckedCreateInput> = {}) {
  const { id } = await tx.buyerBadge.create({ data: { badgeType: "PRE_APPROVED", buyerProfileId: profileId, expiresAt: days(60), grantedAt: days(-1), ...facts }, select: { id: true } });
  return id;
}
const preApproval = async ({ profileId, userId }: Buyer) => (await verification(userId, profileId, null))[0]!;
const takeBack = (userId: string, documentId: string, reviewed: "no" | "yes" = "no") => as(userId, () => withdraw(null, form({ documentId, reviewed })));
const statusOf = async (tx: Tx, id: string) => (await tx.verificationDocument.findUniqueOrThrow({ where: { id } })).reviewStatus;
const testing = () => vi.stubEnv("LIBER_PRODUCTION_TESTING_MODE", "enabled-until-launch");

describe("where a buyer stands", () => {
  it("has the badge first that fits how they pay", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const order = async (financing: "CASH" | "CONVENTIONAL" | null) => (await verification(maya.userId, maya.profileId, financing)).map(({ type }) => type);
    expect(await order("CASH")).toEqual(["VERIFIED_FUNDS", "VERIFIED_IDENTITY", "PRE_APPROVED"]);
    expect(await order("CONVENTIONAL")).toEqual(["PRE_APPROVED", "VERIFIED_FUNDS", "VERIFIED_IDENTITY"]);
    expect(await verification(maya.userId, maya.profileId, null)).toEqual(["PRE_APPROVED", "VERIFIED_FUNDS", "VERIFIED_IDENTITY"].map((type) => ({ state: "NONE", type })));
  }));

  it("goes from nothing over a review to a badge, one state at a time", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const first = await paper(tx, maya);
    expect(await preApproval(maya)).toMatchObject({ id: first, name: "letter.pdf", reason: null, state: "REVIEW", type: "PRE_APPROVED" });
    await tx.verificationDocument.update({ data: { rejectionReason: "The letter has no date.", reviewStatus: "REJECTED" }, where: { id: first } });
    expect(await preApproval(maya)).toMatchObject({ id: first, reason: "The letter has no date.", state: "REJECTED" });
    const second = await paper(tx, maya, { reviewStatus: "APPROVED" });
    await badge(tx, maya, { evidenceDocumentId: second });
    expect(await preApproval(maya)).toMatchObject({ document: { id: second, name: "letter.pdf" }, isTest: false, next: null, soon: false, state: "VERIFIED", until: expect.any(String) });
    expect((await verification(maya.userId, maya.profileId, null)).slice(1)).toEqual([{ state: "NONE", type: "VERIFIED_FUNDS" }, { state: "NONE", type: "VERIFIED_IDENTITY" }]);
  }));

  it("says up to which price a badge counts, and that sellers don't see it when the budget is higher", () => undone(async (tx) => {
    const maya = await buyer(tx, "Maya Rivera", { budgetMax: 800_000 });
    const letter = await paper(tx, maya, { reviewStatus: "APPROVED" });
    await badge(tx, maya, { coversBudget: 800_000, evidenceDocumentId: letter });
    const money = (budgetMax: string) => as(maya.userId, () => saveMoney(null, form({ budgetMax })));
    const seen = async () => buyerFacts(await tx.buyerProfile.findUniqueOrThrow({ select: buyerSelect, where: { id: maya.profileId } })).badges.map(({ type }) => type);
    expect([await preApproval(maya), await seen()]).toMatchObject([{ covers: 800_000, state: "VERIFIED", wants: null }, ["PRE_APPROVED"]]);
    expect(await money("850,000")).toMatchObject({ message: "Saved. Your badge “Pre-approved” covers homes up to $800,000, so sellers don't see it now." });
    expect([await preApproval(maya), await seen()]).toMatchObject([{ covers: 800_000, state: "VERIFIED", wants: 850_000 }, []]);
    // Said once, and not again with every other amount above it.
    expect(await money("900,000")).toMatchObject({ message: "Saved" });
    expect(await money("750,000")).toMatchObject({ message: "Saved" });
    expect([await preApproval(maya), await seen()]).toMatchObject([{ wants: null }, ["PRE_APPROVED"]]);
  }));

  it("keeps the badge while a newer document waits or is turned down", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const old = await paper(tx, maya, { reviewStatus: "APPROVED" });
    await badge(tx, maya, { evidenceDocumentId: old, expiresAt: days(10) });
    const newer = await paper(tx, maya);
    expect(await preApproval(maya)).toMatchObject({ document: { id: old }, next: { id: newer, state: "REVIEW" }, soon: true, state: "VERIFIED" });
    await tx.verificationDocument.update({ data: { rejectionReason: "Another name.", reviewStatus: "REJECTED" }, where: { id: newer } });
    expect(await preApproval(maya)).toMatchObject({ next: { reason: "Another name.", state: "REJECTED" }, state: "VERIFIED" });
  }));

  it("says that a badge ended the minute it does, and why", () => undone(async (tx) => {
    const maya = await buyer(tx);
    await paper(tx, maya, { rejectionReason: "Long ago.", reviewStatus: "REJECTED" });
    const letter = await paper(tx, maya, { reviewStatus: "APPROVED" });
    const id = await badge(tx, maya, { evidenceDocumentId: letter, expiresAt: days(-0.001) });
    expect(await preApproval(maya)).toMatchObject({ at: expect.any(String), reason: null, state: "ENDED" });
    await tx.buyerBadge.update({ data: { endedAt: new Date(), endedReason: "The lender took the letter back.", status: "REVOKED" }, where: { id } });
    expect(await preApproval(maya)).toMatchObject({ reason: "The lender took the letter back.", state: "ENDED" });
  }));

  it("says nothing about an older badge once the newest document was taken back", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const old = await paper(tx, maya, { reviewStatus: "APPROVED" });
    await badge(tx, maya, { createdAt: days(-90), endedAt: days(-60), endedReason: "The lender couldn't confirm it.", evidenceDocumentId: old, status: "REVOKED" });
    expect(await preApproval(maya)).toMatchObject({ reason: "The lender couldn't confirm it.", state: "ENDED" });
    const newer = await paper(tx, maya, { reviewStatus: "APPROVED" });
    await badge(tx, maya, { evidenceDocumentId: newer });
    expect(await takeBack(maya.userId, newer, "yes")).toMatchObject({ ok: true });
    expect(await preApproval(maya)).toEqual({ state: "NONE", type: "PRE_APPROVED" });
  }));

  it("shows nobody else's documents", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const omar = await buyer(tx, "Omar Haddad");
    await paper(tx, maya);
    expect(await preApproval(omar)).toEqual({ state: "NONE", type: "PRE_APPROVED" });
    expect((await verification(omar.userId, maya.profileId, null))[0]).toEqual({ state: "NONE", type: "PRE_APPROVED" });
  }));
});

describe("taking a document back", () => {
  it("works while it waits, and twice", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const id = await paper(tx, maya);
    expect(await takeBack(maya.userId, id)).toMatchObject({ message: "Withdrawn", ok: true });
    expect(await takeBack(maya.userId, id)).toMatchObject({ ok: true });
    expect(await tx.verificationDocument.findUniqueOrThrow({ where: { id } })).toMatchObject({ reviewedAt: expect.any(Date), reviewedByUserId: null, reviewStatus: "WITHDRAWN" });
    expect(await preApproval(maya)).toEqual({ state: "NONE", type: "PRE_APPROVED" });
  }));

  it("ends the badge that rests on it, and no other", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const letter = await paper(tx, maya, { reviewStatus: "APPROVED" });
    await badge(tx, maya, { evidenceDocumentId: letter });
    const passport = await paper(tx, maya, { reviewStatus: "APPROVED" }, "IDENTITY");
    await badge(tx, maya, { badgeType: "VERIFIED_IDENTITY", evidenceDocumentId: passport, expiresAt: null });
    expect(await takeBack(maya.userId, letter, "yes")).toMatchObject({ ok: true });
    expect(await verification(maya.userId, maya.profileId, null)).toMatchObject([{ state: "NONE" }, { state: "NONE" }, { document: { id: passport }, state: "VERIFIED", until: null }]);
  }));

  it("asks again when it was decided in the meantime", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const approved = await paper(tx, maya, { reviewStatus: "APPROVED" });
    await badge(tx, maya, { evidenceDocumentId: approved });
    vi.mocked(refresh).mockClear();
    const answer = await takeBack(maya.userId, approved);
    expect(answer).toMatchObject({ code: "CONFLICT", ok: false });
    expect(!answer.ok && answer.message).toContain("just approved");
    // The page is read again with the answer, and says what this would end. Then it does.
    expect(refresh).toHaveBeenCalled();
    expect(await preApproval(maya)).toMatchObject({ document: { id: approved }, state: "VERIFIED" });
    expect(await takeBack(maya.userId, approved, "yes")).toMatchObject({ ok: true });
    expect(await preApproval(maya)).toEqual({ state: "NONE", type: "PRE_APPROVED" });
    const rejected = await paper(tx, maya, { reviewStatus: "REJECTED" }, "IDENTITY");
    expect(await takeBack(maya.userId, rejected)).toMatchObject({ code: "CONFLICT", ok: false });
    expect(await statusOf(tx, rejected)).toBe("REJECTED");
  }));

  it("answers strangers the same as for a document that does not exist", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const id = await paper(tx, maya);
    const sellerId = await seller(tx);
    const omar = await buyer(tx, "Omar Haddad");
    const adminId = await person(tx, ["ADMIN", "BUYER"]);
    const answers: ActionResult<unknown>[] = [];
    for (const userId of [omar.userId, sellerId, adminId]) for (const documentId of [id, "nothing"]) answers.push(await takeBack(userId, documentId));
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
    expect(answers[0]).toMatchObject({ code: "NOT_FOUND", ok: false });
    expect(await statusOf(tx, id)).toBe("PENDING");
  }));

  it("leaves the papers of a home alone", () => undone(async (tx) => {
    const maya = await buyer(tx);
    const { id } = await tx.verificationDocument.create({
      data: { documentType: "OWNERSHIP", propertyId: await home(tx, maya.userId), storagePath: `${maya.userId}/deed.pdf`, uploadedByUserId: maya.userId, userId: maya.userId },
    });
    expect(await takeBack(maya.userId, id)).toMatchObject({ code: "NOT_FOUND", ok: false });
  }));
});

describe("a test pre-approval", () => {
  const give = (userId: string) => as(userId, () => giveMyselfTestBadge(null, form({})));

  it("does not exist outside testing mode", () => undone(async (tx) => {
    const maya = await buyer(tx);
    expect(await give(maya.userId)).toMatchObject({ code: "NOT_FOUND", ok: false });
    await badge(tx, maya, { isTest: true });
    expect(await preApproval(maya)).toEqual({ state: "NONE", type: "PRE_APPROVED" });
  }));

  it("lasts a day, once, and is marked as a test", () => undone(async (tx) => {
    testing();
    const maya = await buyer(tx);
    expect(await give(maya.userId)).toMatchObject({ ok: true });
    expect(await give(maya.userId)).toMatchObject({ ok: true });
    const badges = await tx.buyerBadge.findMany({ where: { buyerProfileId: maya.profileId } });
    expect(badges).toHaveLength(1);
    expect(badges[0]).toMatchObject({ badgeType: "PRE_APPROVED", evidenceDocumentId: null, isTest: true, status: "ACTIVE" });
    expect(Math.round((badges[0]!.expiresAt!.getTime() - Date.now()) / 3_600_000)).toBe(24);
    expect(await preApproval(maya)).toMatchObject({ document: null, isTest: true, soon: false, state: "VERIFIED" });
    const letter = await paper(tx, maya);
    expect(await preApproval(maya)).toMatchObject({ isTest: true, next: { id: letter, state: "REVIEW" } });
  }));

  it("follows one that ended, and never replaces a real one", () => undone(async (tx) => {
    testing();
    const maya = await buyer(tx);
    const old = await badge(tx, maya, { expiresAt: days(-1), isTest: true });
    expect(await give(maya.userId)).toMatchObject({ ok: true });
    expect(await tx.buyerBadge.findUniqueOrThrow({ where: { id: old } })).toMatchObject({ endedAt: expect.any(Date), status: "EXPIRED" });
    const omar = await buyer(tx, "Omar Haddad");
    await badge(tx, omar, { evidenceDocumentId: await paper(tx, omar, { reviewStatus: "APPROVED" }) });
    expect(await give(omar.userId)).toMatchObject({ code: "CONFLICT", ok: false });
    expect(await give(await person(tx, ["BUYER"]))).toMatchObject({ code: "INVALID", message: "Fill in your profile first.", ok: false });
  }));
});
