import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  queryRaw: vi.fn(),
  findFirst: vi.fn(),
  syntheticApprovals: vi.fn(),
}));

vi.mock("@liber/db", () => ({ prisma: { $queryRaw: mocks.queryRaw, invite: { findFirst: mocks.findFirst } } }));
vi.mock("../session", async () => (await import("../session-mock.test-helper")).sessionModuleMock(mocks.session));
vi.mock("../messaging/service", () => ({ lockAndAssertInvitePairAvailable: vi.fn() }));
vi.mock("../rate-limit", () => ({ checkRateLimit: vi.fn() }));
vi.mock("../synthetic-property-review", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../synthetic-property-review")>()),
  activeSyntheticPropertyApprovals: mocks.syntheticApprovals,
}));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));

import { syntheticPropertyVersionKey, TEST_PROPERTY_LABEL } from "../synthetic-property-review";
import { getBuyerInviteProperty } from "./invites";

const buyerId = "10000000-0000-4000-8000-000000000001";
const sellerId = "10000000-0000-4000-8000-000000000002";
const inviteId = "synthetic-invite";
const sql = (call: unknown[]) => (call[0] as TemplateStringsArray).join("?");

const dbInvite = () => ({
  buyerProfile: { displayName: "Synthetic buyer", userId: buyerId, user: { name: "Jules Park" } },
  buyerProfileId: "synthetic-profile",
  conversation: { id: "synthetic-conversation", messages: [] },
  expiresAt: new Date("2099-01-01T00:00:00Z"),
  id: inviteId,
  message: "Thought this home might fit your search.",
  property: {
    addressLine1: "12 Elm St",
    addressLine2: "Unit 4",
    bathrooms: 2,
    bedrooms: 3,
    city: "Pasadena",
    condition: "Move-in ready",
    description: "  Quiet street near the park.  ",
    features: ["Pool", "ADU"],
    identityVersion: 2,
    // Photos arrive in the seller's order; the replaced identity's photo must not leak through.
    images: [
      { altText: "  Front of the house ", id: "photo-front", propertyIdentityVersion: 2 },
      { altText: null, id: "photo-old", propertyIdentityVersion: 1 },
      { altText: "", id: "photo-kitchen", propertyIdentityVersion: 2 },
    ],
    lotSize: 6200,
    ownershipVerificationStatus: "APPROVED",
    price: "1250000.00",
    propertyType: "HOME",
    squareFeet: 1800,
    state: "CA",
    zip: "91101",
  },
  propertyId: "synthetic-property",
  propertyIdentityVersion: 2,
  sellerId,
  sentAt: new Date("2026-11-01T10:00:00Z"),
  status: "SENT",
  title: "Property invite",
});

describe("buyer invite property page", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.session.mockResolvedValue({ id: buyerId, roles: ["BUYER"] });
    mocks.queryRaw.mockResolvedValue([{ allowed: true }]);
    mocks.findFirst.mockResolvedValue(dbInvite());
    mocks.syntheticApprovals.mockResolvedValue(new Set());
  });

  it("requires a buyer session before reading anything", async () => {
    mocks.session.mockResolvedValue(null);
    await expect(getBuyerInviteProperty(inviteId)).rejects.toThrow("redirect:/login");
    mocks.session.mockResolvedValue({ id: sellerId, roles: ["SELLER"] });
    await expect(getBuyerInviteProperty(inviteId)).rejects.toThrow("redirect:/seller/properties");
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  it("checks the invite access rule for this buyer and reads nothing when it fails", async () => {
    mocks.queryRaw.mockResolvedValue([{ allowed: false }]);
    await expect(getBuyerInviteProperty(inviteId)).resolves.toBeNull();
    expect(sql(mocks.queryRaw.mock.calls[0]!)).toContain("app_private.is_invite_property_access_valid(?, ?::uuid)");
    expect(mocks.queryRaw.mock.calls[0]!.slice(1)).toEqual([inviteId, buyerId]);
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  it("ignores empty and oversized ids without a query", async () => {
    await expect(getBuyerInviteProperty("")).resolves.toBeNull();
    await expect(getBuyerInviteProperty("x".repeat(201))).resolves.toBeNull();
    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });

  it("scopes the read to the buyer's own invite and returns null when it is not theirs", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(getBuyerInviteProperty(inviteId)).resolves.toBeNull();
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: inviteId, buyerProfile: { userId: buyerId } } }));
  });

  it("returns every current fact and the current identity's photos in the seller's order", async () => {
    const property = await getBuyerInviteProperty(inviteId);
    const select = mocks.findFirst.mock.calls[0]![0].include.property.select;
    expect(select.images).toEqual({
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      select: { altText: true, id: true, propertyIdentityVersion: true },
    });
    expect(property).toMatchObject({
      conversationId: undefined,
      imageIds: ["photo-front", "photo-kitchen"],
      photos: [{ alt: "Front of the house", id: "photo-front" }, { id: "photo-kitchen" }],
      property: "12 Elm St",
      propertyAddress: "12 Elm St, Unit 4",
      propertyBathrooms: 2,
      propertyBedrooms: 3,
      propertyCondition: "Move-in ready",
      propertyFeatures: ["Pool", "ADU"],
      propertyLocation: "Pasadena, CA 91101",
      propertyLotSize: 6200,
      propertyNote: "Quiet street near the park.",
      propertyPrice: 1_250_000,
      propertySquareFeet: 1800,
      propertyStatus: "Ownership verified",
      status: "Sent",
    });
  });

  it("keeps the test-approval label on synthetic properties", async () => {
    mocks.syntheticApprovals.mockResolvedValue(new Set([syntheticPropertyVersionKey({ id: "synthetic-property", identityVersion: 2 })]));
    await expect(getBuyerInviteProperty(inviteId)).resolves.toMatchObject({ propertyStatus: TEST_PROPERTY_LABEL });
  });
});
