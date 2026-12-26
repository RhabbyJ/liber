import type { Prisma } from "@liber/db";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { admin, sentHome } from "../admin/fixtures.test-helper";
import type { Tx } from "../core/db";
import { buyer, person, seller, undone } from "../test/database";
import { reviewTime } from "./review-time";

const desk = vi.hoisted(() => ({ waitingFor: [] as number[] }));
const HOUR = 3_600_000;
// Who waits on the shared local desk is not up to these tests.
vi.mock("../admin/waiting", () => ({ waitingCases: async () => desk.waitingFor.map((hours) => ({ since: new Date(Date.now() - hours * HOUR) })) }));
beforeEach(() => { desk.waitingFor = []; });

const sent = (hours: number) => new Date(Date.now() - hours * HOUR);
const many = (count: number, hours: number) => Array<number>(count).fill(hours);
/** An entry of the history. Newer than any other one here, so that only the thirty of a test count. */
const decided = (actorUserId: string, action: string, targetType: string, targetId: string): Prisma.AdminAuditLogCreateManyInput =>
  ({ action, actorUserId, createdAt: new Date(Date.now() + 60_000), targetId, targetType });

/** Thirty documents that were decided after so many hours. */
async function documents(tx: Tx, hours: number[]) {
  const [adminId, { profileId, userId }] = [await admin(tx), await buyer(tx)];
  const papers = hours.map((ago) => ({
    buyerProfileId: profileId, documentType: "PRE_APPROVAL" as const, id: randomUUID(), reviewStatus: "REJECTED" as const, storagePath: `${userId}/${randomUUID()}.pdf`, uploadedAt: sent(ago),
    uploadedByUserId: userId, userId,
  }));
  await tx.verificationDocument.createMany({ data: papers });
  await tx.adminAuditLog.createMany({ data: papers.map(({ id }) => decided(adminId, "document.rejected", "document", id)) });
  return { adminId, papers };
}

describe("how long a review takes", () => {
  it("is what three out of four took, in words somebody can count on", () => undone(async (tx) => {
    await documents(tx, [...many(23, 2), ...many(7, 100)]);
    expect(await reviewTime("DOCUMENT")).toBe("Most documents are reviewed within a few hours.");
  }));

  it("is not said when it takes longer than a week", () => undone(async (tx) => {
    await documents(tx, [...many(22, 2), ...many(8, 200)]);
    expect(await reviewTime("DOCUMENT")).toBeNull();
  }));

  it("counts whoever waits longer than that by now, and nobody who has only just come", () => undone(async (tx) => {
    await documents(tx, many(30, 20));
    desk.waitingFor = [...many(40, 1), ...many(5, 40)];
    expect(await reviewTime("DOCUMENT")).toBe("Most documents are reviewed within a day.");
    desk.waitingFor = many(20, 40);
    expect(await reviewTime("DOCUMENT")).toBe("Most documents are reviewed within two days.");
  }));

  it("ends with the first decision, not with a better reason later", () => undone(async (tx) => {
    const { adminId, papers } = await documents(tx, many(30, 2));
    await tx.adminAuditLog.createMany({
      data: papers.map(({ id }) => ({ ...decided(adminId, "document.rejected", "document", id), createdAt: new Date(Date.now() + 100 * HOUR) })),
    });
    expect(await reviewTime("DOCUMENT")).toBe("Most documents are reviewed within a few hours.");
  }));

  it("is known for homes, from the later one of their two papers", () => undone(async (tx) => {
    const [reviewerUserId, sellerId] = [await admin(tx), await seller(tx)];
    const { homeId, idPaper } = await sentHome(tx, sellerId, { ago: 90 * 60 });
    const bills = many(30, 40).map((ago) => ({
      documentType: "OWNERSHIP" as const, id: randomUUID(), ownershipEvidenceKind: "PROPERTY_ADDRESS_PROOF" as const, propertyId: homeId, propertyIdentityVersion: 1,
      reviewStatus: "REJECTED" as const, storagePath: `${sellerId}/${randomUUID()}.pdf`, uploadedAt: sent(ago), uploadedByUserId: sellerId, userId: sellerId,
    }));
    await tx.verificationDocument.createMany({ data: bills });
    await tx.propertyVerificationDecision.createMany({
      data: bills.map(({ id }) => ({
        addressEvidenceDocumentId: id, checklist: {}, decision: "REJECTED" as const, governmentIdDocumentId: idPaper, propertyId: homeId, propertyIdentityVersion: 1,
        reviewedAt: new Date(Date.now() + 60_000), reviewerUserId,
      })),
    });
    expect(await reviewTime("HOME")).toBe("Most homes are reviewed within two days.");
  }));

  it("is known for sellers", () => undone(async (tx) => {
    const adminId = await admin(tx);
    const people: string[] = [];
    for (let count = 0; count < 30; count += 1) people.push(await person(tx, ["SELLER"], "Nora Ellison"));
    await tx.sellerAccess.deleteMany({ where: { userId: { in: people } } });
    await tx.sellerAccess.createMany({ data: people.map((userId) => ({ createdAt: sent(20), status: "APPROVED" as const, userId })) });
    await tx.adminAuditLog.createMany({ data: people.map((id) => decided(adminId, "seller.approved", "user", id)) });
    expect(await reviewTime("SELLER")).toBe("Most sellers hear from us within a day.");
  }));
});
