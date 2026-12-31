import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Tx } from "../core/db";
import { home, person, seller, undone } from "../test/database";
import { readyHomeIds } from "./mine";
import { homeStatuses, type HomeStatus } from "./status";

const kindOf = async (sellerId: string, id: string) => (await homeStatuses(sellerId, [id])).get(id);

describe("where a home stands", () => {
  it("is ready exactly when the database lets it invite", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const both = [false, true];
    let number = 0; // the same address is never verified twice
    const homes = both.flatMap((archived) => both.flatMap((attested) => both.flatMap((priced) => ([null, 1, 2] as const).flatMap((testApprovedVersion) =>
      (["NOT_SUBMITTED", "PENDING", "APPROVED", "REJECTED"] as const).map((ownershipVerificationStatus) => ({
        ...(attested ? { attestationVersion: "test", authorityAttestedAt: new Date(), authorityAttestedByUserId: sellerId, authorityAttestedIdentityVersion: 1 } : {}),
        addressLine1: `${number += 1} Test Street`, archivedAt: archived ? new Date() : null, city: "Pasadena", id: randomUUID(), ownershipVerificationStatus, ownerUserId: sellerId,
        price: priced ? 900_000 : null, propertyType: "HOME" as const, state: "CA", testApprovedVersion, zip: "91104",
      }))))));
    await tx.sellerProperty.createMany({ data: homes });
    const [statuses, ready] = await Promise.all([homeStatuses(sellerId), readyHomeIds(sellerId)]);
    expect(statuses.size).toBe(96);
    expect(ready.size).toBeGreaterThan(0);
    for (const one of homes) expect([one, statuses.get(one.id)!.kind === "READY"]).toEqual([one, ready.has(one.id)]);
    for (const one of homes) if (one.archivedAt) expect(statuses.get(one.id)).toEqual({ deletable: one.ownershipVerificationStatus === "NOT_SUBMITTED", kind: "ARCHIVED", sold: false });
  }));

  it("goes from the address to the review, its answer, and back to the beginning with another address", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const { id } = await tx.sellerProperty.create({ data: { city: "Pasadena", ownerUserId: sellerId, propertyType: "HOME" } });
    const change = (data: Parameters<Tx["sellerProperty"]["update"]>[0]["data"]) => tx.sellerProperty.update({ data, where: { id } });
    const steps: [() => Promise<unknown>, HomeStatus | object][] = [
      [async () => undefined, { kind: "NEEDS_DETAILS" }],
      [() => change({ addressLine1: "12 Test Way", zip: "91104" }), { kind: "NEEDS_PROOF" }],
      [() => change({ attestationVersion: "test", authorityAttestedAt: new Date("2026-12-01T10:00:00Z"), authorityAttestedByUserId: sellerId, authorityAttestedIdentityVersion: 1, ownershipVerificationStatus: "PENDING" }),
        { kind: "IN_REVIEW", since: "2026-12-01T10:00:00.000Z" }],
      [() => change({ testApprovedVersion: 1 }), { kind: "READY", test: true }],
      [() => change({ ownershipVerificationStatus: "APPROVED" }), { kind: "READY", test: false }],
      [() => change({ ownershipVerificationStatus: "REJECTED", testApprovedVersion: null }), { kind: "REJECTED", reason: null }],
      [() => change({ addressLine1: "14 Test Way" }), { kind: "NEEDS_PROOF" }],
      [() => change({ archivedAt: new Date() }), { deletable: true, kind: "ARCHIVED", sold: false }],
    ];
    for (const [step, status] of steps) {
      await step();
      expect(await kindOf(sellerId, id)).toEqual(status);
    }
  }));

  it("tells the reviewer's newest reason for the home as it is now", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const reviewer = await person(tx, ["ADMIN"]);
    const id = await home(tx, sellerId);
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "REJECTED" }, where: { id } });
    const paper = async (ownershipEvidenceKind: "GOVERNMENT_ID" | "PROPERTY_ADDRESS_PROOF") => (await tx.verificationDocument.create({
      data: { documentType: "OWNERSHIP", ownershipEvidenceKind, propertyId: id, propertyIdentityVersion: 1, storagePath: randomUUID(), userId: sellerId },
    })).id;
    const papers = { addressEvidenceDocumentId: await paper("PROPERTY_ADDRESS_PROOF"), governmentIdDocumentId: await paper("GOVERNMENT_ID") };
    const decide = (decision: "APPROVED" | "REJECTED", notes: string | null, hoursAgo: number, propertyIdentityVersion = 1) => tx.propertyVerificationDecision.create({
      data: { ...papers, checklist: {}, decision, notes, propertyId: id, propertyIdentityVersion, reviewedAt: new Date(Date.now() - hoursAgo * 3_600_000), reviewerUserId: reviewer },
    });
    await decide("REJECTED", "The photo ID has expired.", 5);
    await decide("REJECTED", "The bill shows another address.", 2);
    expect(await kindOf(sellerId, id)).toEqual({ kind: "REJECTED", reason: "The bill shows another address." });
    // Taken back by LiberDoor: it waits since then, and says why. Sent again by the seller, it waits since that.
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id } });
    await tx.sellerProperty.update({ data: { authorityAttestedAt: new Date(Date.now() - 9 * 3_600_000) }, where: { id } });
    expect(await kindOf(sellerId, id)).toMatchObject({ kind: "IN_REVIEW", reason: "The bill shows another address." });
    const sent = new Date();
    await tx.sellerProperty.update({ data: { authorityAttestedAt: sent }, where: { id } });
    expect(await kindOf(sellerId, id)).toEqual({ kind: "IN_REVIEW", since: sent.toISOString() });
  }));

  it("is told to the owner only", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    const id = await home(tx, sellerId);
    expect([...await homeStatuses(await seller(tx, "Other Seller"))]).toEqual([]);
    expect(await kindOf(await seller(tx, "Third Seller"), id)).toBeUndefined();
    expect([...await homeStatuses(sellerId, [])]).toEqual([]);
  }));
});
