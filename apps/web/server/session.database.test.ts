import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getClaims: vi.fn() }));
vi.unmock("./session");
vi.mock("./supabase", () => ({ sessionAuth: async () => auth }));

import { TERMS_VERSION } from "../lib/terms";
import type { Tx } from "./core/db";
import { getSessionUser, requireSessionRole, requireUser } from "./session";
import { buyer, person, seller, undone } from "./test/database";

/** Signs this person in the way Supabase does: a session in its table, and a token that names it. */
async function signIn(tx: Tx, userId: string) {
  const sessionId = randomUUID();
  await tx.$executeRaw`INSERT INTO auth.sessions (id, user_id, created_at, updated_at) VALUES (${sessionId}::uuid, ${userId}::uuid, now(), now())`;
  auth.getClaims.mockResolvedValue({ data: { claims: { roles: ["ADMIN"], session_id: sessionId, sub: userId } }, error: null });
  return sessionId;
}

beforeEach(() => auth.getClaims.mockReset().mockResolvedValue({ data: null, error: null }));
afterEach(() => vi.unstubAllEnvs());

describe("who is signed in", () => {
  it("comes from the database, whatever the token claims", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    await tx.user.update({ data: { termsVersion: TERMS_VERSION }, where: { id: userId } });
    await signIn(tx, userId);
    expect(await getSessionUser()).toEqual({
      avatarVariant: expect.any(String), buyerProfile: { hidden: false, id: profileId, status: "ACTIVE" }, email: `${userId}@test.invalid`, id: userId,
      name: "Maya Rivera", roles: ["BUYER"], sellerStatus: null,
    });
    // Seen just now, so sellers see an active buyer.
    expect((await tx.user.findUniqueOrThrow({ where: { id: userId } })).lastActiveAt!.getTime()).toBeGreaterThan(Date.now() - 60_000);

    await signIn(tx, await seller(tx));
    expect(await getSessionUser()).toMatchObject({ buyerProfile: null, roles: ["SELLER"], sellerStatus: "APPROVED" });
  }));

  it("ends with the session, the account's suspension or a changed address, at once", () => undone(async (tx) => {
    const id = await person(tx, ["BUYER"]);
    await signIn(tx, id); // on another device, where they stay logged in
    const sessionId = await signIn(tx, id);
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: "Test" }, where: { id } });
    expect(await getSessionUser()).toBeNull();
    await tx.user.update({ data: { email: `old-${id}@test.invalid`, status: "ACTIVE", suspendedAt: null, suspendedReason: null }, where: { id } });
    expect(await getSessionUser()).toBeNull();
    await tx.user.update({ data: { email: `${id}@test.invalid` }, where: { id } });
    expect(await getSessionUser()).not.toBeNull();
    await tx.$executeRaw`DELETE FROM auth.sessions WHERE id = ${sessionId}::uuid`;
    expect(await getSessionUser()).toBeNull();
  }));

  it("is unknown, not nobody, while Supabase cannot be asked", () => undone(async () => {
    auth.getClaims.mockResolvedValue({ data: null, error: { name: "AuthRetryableFetchError", status: 0 } });
    await expect(getSessionUser()).rejects.toMatchObject({ code: "UNAVAILABLE" });
    auth.getClaims.mockResolvedValue({ data: null, error: { name: "AuthInvalidJwtError", status: 400 } });
    expect(await getSessionUser()).toBeNull();
  }));

  it("sends people where they belong", () => undone(async (tx) => {
    await expect(requireUser("/messages?show=unread")).rejects.toMatchObject({ digest: expect.stringContaining("/login/again?next=%2Fmessages%3Fshow%3Dunread") });
    // A page of the other side is not there for them, whoever sent the link. Somebody new still has to say which side is theirs.
    const nothing = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };
    await signIn(tx, await person(tx, ["BUYER"]));
    await expect(requireSessionRole("ADMIN", "/admin")).rejects.toMatchObject(nothing);
    await expect(requireSessionRole("SELLER", "/seller/properties")).rejects.toMatchObject(nothing);
    await expect(requireSessionRole("BUYER", "/buyer/profile")).resolves.toMatchObject({ roles: ["BUYER"] });
    await signIn(tx, await person(tx, []));
    await expect(requireSessionRole("BUYER", "/buyer/profile")).rejects.toMatchObject({ digest: expect.stringMatching(/NEXT_REDIRECT.*;\/account;/) });
  }));
});

describe("testing mode", () => {
  it("makes everybody an admin and a seller approved, except one an admin suspended", () => undone(async (tx) => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("LIBER_PRODUCTION_TESTING_MODE", "enabled-until-launch");
    const id = await person(tx, ["SELLER"]);
    await tx.sellerAccess.upsert({ create: { status: "PENDING", userId: id }, update: { status: "PENDING" }, where: { userId: id } });
    await signIn(tx, id);
    expect(await getSessionUser()).toMatchObject({ roles: ["SELLER", "ADMIN"], sellerStatus: "APPROVED" });
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: id } });
    expect(await getSessionUser()).toMatchObject({ sellerStatus: "SUSPENDED" });
    expect(await tx.adminAuditLog.count({ where: { action: "testing_mode.access_granted", targetId: id } })).toBe(1);
  }));
});
