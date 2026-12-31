import { afterEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { home, person, seller, undone } from "../test/database";
import { sellerStep } from "./seller-step";

afterEach(() => vi.unstubAllEnvs());

const withoutAccess = async (tx: Tx) => person(tx, ["SELLER"]);
const access = (tx: Tx, userId: string, data: { reason?: string; reviewedAt?: Date; status: "APPROVED" | "PENDING" | "REJECTED" | "SUSPENDED" }) =>
  tx.sellerAccess.upsert({ create: { ...data, userId }, update: { reason: null, reviewedAt: null, ...data }, where: { userId } });

describe("what stands between a seller and whole buyers", () => {
  it("is a home, then its papers, then us, and nothing once they are approved", () => undone(async (tx) => {
    const userId = await withoutAccess(tx);
    expect(await sellerStep(userId)).toEqual({ hasHome: false, href: "/seller/properties/new", kind: "verify", price: null });
    const propertyId = await home(tx, userId, { ownershipVerificationStatus: "NOT_SUBMITTED" });
    expect(await sellerStep(userId)).toMatchObject({ hasHome: true, href: expect.stringContaining(propertyId), kind: "verify" });
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "PENDING" }, where: { id: propertyId } });
    expect(await sellerStep(userId)).toEqual({ kind: "home" });
    expect(await sellerStep(await seller(tx))).toBeNull();
  }));

  it("names the price of the ID check while there is one to pay", () => undone(async (tx) => {
    vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
    expect(await sellerStep(await withoutAccess(tx))).toMatchObject({ kind: "verify", price: "$19" });
  }));

  it("is our decision where an admin made one, whatever homes there are", () => undone(async (tx) => {
    const userId = await withoutAccess(tx);
    await access(tx, userId, { reason: "The name differs.", reviewedAt: new Date(), status: "REJECTED" });
    expect(await sellerStep(userId)).toEqual({ kind: "rejected", reason: "The name differs." });
    await access(tx, userId, { reason: "We are looking into it.", reviewedAt: new Date(), status: "SUSPENDED" });
    expect(await sellerStep(userId)).toEqual({ kind: "hold", ours: false, reason: "We are looking into it." });
    await access(tx, userId, { reviewedAt: new Date(), status: "PENDING" });
    expect(await sellerStep(userId)).toEqual({ kind: "account" });
  }));
});
