import { prisma } from "@liber/db";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", async () => (await import("./supabase.test-helper")).headersMock);
vi.mock("../supabase", async () => (await import("./supabase.test-helper")).supabaseMock);

import { closeAccount } from "../admin/accounts";
import { logged } from "../admin/fixtures.test-helper";
import { isApprovedSeller, seesBuyers } from "../authz";
import type { Tx } from "../core/db";
import { buyersOpenTo } from "../buyers/access";
import { as, buyer, form, person, refusal, seller, sessionUser, undone } from "../test/database";
import { addMySide } from "./settings";
import { addSide } from "./sides";

const press = (id: string, fields: Record<string, string>) => as(id, () => addMySide(null, form(fields)));
const rolesOf = async (tx: Tx, id: string) => (await tx.user.findUniqueOrThrow({ select: { roles: true }, where: { id } })).roles;
const accessOf = (tx: Tx, userId: string) => tx.sellerAccess.findUnique({ select: { reason: true, reviewedAt: true, reviewedByUserId: true, status: true }, where: { userId } });
/** As right after a sign-up. */
const ASKED = { reason: null, reviewedAt: null, reviewedByUserId: null, status: "PENDING" };

describe("adding the other side", () => {
  it("lets a buyer sell, once, with the access of a new seller", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    const other = await buyer(tx, "Sven Holm");
    for (let times = 0; times < 2; times += 1) expect(await press(userId, { side: "SELLER" })).toEqual({ next: "/seller/properties/new", ok: true });
    expect(await rolesOf(tx, userId)).toEqual(["BUYER", "SELLER"]);
    expect(await accessOf(tx, userId)).toEqual(ASKED);
    expect(await logged(tx, userId)).toEqual([{ action: "person.side_added", actorUserId: userId, metadata: { side: "SELLER" } }]);
    // No whole profiles before a home is verified, and their own profile goes on.
    const me = (await sessionUser(tx, userId))!;
    expect([isApprovedSeller(me), seesBuyers(me)]).toEqual([false, false]);
    expect((await buyersOpenTo(me, [other.profileId])).size).toBe(0);
    expect(me.buyerProfile).toMatchObject({ id: profileId, status: "ACTIVE" });
  }));

  it("lets a seller buy, and leaves their access alone", () => undone(async (tx) => {
    const id = await seller(tx);
    const before = await accessOf(tx, id);
    expect(await press(id, { side: "BUYER" })).toEqual({ next: "/buyer/profile", ok: true });
    expect(await rolesOf(tx, id)).toEqual(["SELLER", "BUYER"]);
    expect(await accessOf(tx, id)).toEqual(before);
    expect(await logged(tx, id)).toEqual([{ action: "person.side_added", actorUserId: id, metadata: { side: "BUYER" } }]);
  }));

  it("never makes an admin, and never anybody else a seller", () => undone(async (tx) => {
    const [id, stranger] = [await person(tx, ["BUYER"]), await person(tx, ["BUYER"])];
    for (const fields of [{ side: "ADMIN" }, { side: "" }, { role: "SELLER" }] as Record<string, string>[]) expect(await press(id, fields)).toMatchObject({ code: "INVALID" });
    expect(await rolesOf(tx, id)).toEqual(["BUYER"]);
    expect(await press(id, { id: stranger, side: "SELLER", userId: stranger })).toMatchObject({ ok: true });
    expect(await rolesOf(tx, stranger)).toEqual(["BUYER"]);
    expect(await addMySide(null, form({ side: "SELLER" }))).toMatchObject({ code: "SIGNED_OUT" });
  }));

  it("is not for whoever has no side yet, and an admin keeps their role", () => undone(async (tx) => {
    const [nobody, admin, both] = [await person(tx, []), await person(tx, ["ADMIN"]), await person(tx, ["BUYER", "ADMIN"])];
    for (const id of [nobody, admin]) expect(await press(id, { side: "SELLER" })).toMatchObject({ code: "CONFLICT" });
    expect([await rolesOf(tx, nobody), await rolesOf(tx, admin)]).toEqual([[], ["ADMIN"]]);
    expect(await press(both, { side: "SELLER" })).toMatchObject({ ok: true });
    expect(await rolesOf(tx, both)).toEqual(["BUYER", "ADMIN", "SELLER"]);
  }));

  it("is refused for a suspended and for a closed account, also when that happens at the same moment", () => undone(async (tx) => {
    const [suspended, closed] = [await person(tx, ["BUYER"]), await person(tx, ["BUYER"])];
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: "Spam" }, where: { id: suspended } });
    await closeAccount(closed);
    for (const id of [suspended, closed]) {
      expect(await press(id, { side: "SELLER" })).toMatchObject({ code: "SIGNED_OUT" });
      // Past the first look, which was a moment earlier.
      expect(await refusal(tx, () => addSide(id, "SELLER"))).toMatchObject({ code: "SIGNED_OUT" });
      expect(await rolesOf(tx, id)).toEqual(["BUYER"]);
      expect(await accessOf(tx, id)).toBeNull();
    }
  }));

  it("opens nothing that is left over, and keeps what an admin has refused", () => undone(async (tx) => {
    const [approved, refused] = [await person(tx, ["BUYER"]), await person(tx, ["BUYER"])];
    await tx.sellerAccess.create({ data: { reviewedAt: new Date(), status: "APPROVED", userId: approved } });
    await tx.sellerAccess.create({ data: { reason: "Not a seller", reviewedAt: new Date(), status: "REJECTED", userId: refused } });
    for (const id of [approved, refused]) await addSide(id, "SELLER");
    expect(await accessOf(tx, approved)).toEqual(ASKED);
    expect(await accessOf(tx, refused)).toMatchObject({ reason: "Not a seller", status: "REJECTED" });
  }));

  it("has a limit", () => undone(async (tx) => {
    const id = await person(tx, ["BUYER"]);
    for (let times = 0; times < 20; times += 1) await press(id, { side: "SELLER" });
    expect(await press(id, { side: "SELLER" })).toMatchObject({ code: "RATE_LIMITED" });
  }));
});

// Two windows need two real connections, so this person has real rows until it is over.
it("happens once when two windows press at the same moment", async () => {
  const db = prisma as unknown as Tx;
  for (let round = 0; round < 4; round += 1) {
    const id = await prisma.$transaction((tx) => person(tx, ["BUYER"]));
    try {
      await Promise.all([addSide(id, "SELLER"), addSide(id, "SELLER"), addSide(id, "SELLER")]);
      expect(await rolesOf(db, id)).toEqual(["BUYER", "SELLER"]);
      expect(await logged(db, id)).toHaveLength(1);
      expect(await accessOf(db, id)).toEqual(ASKED);
    } finally {
      await prisma.$transaction([
        prisma.$executeRaw`DELETE FROM public."AdminAuditLog" WHERE "targetId" = ${id}`, prisma.$executeRaw`DELETE FROM public."SellerAccess" WHERE "userId" = ${id}::uuid`,
        prisma.$executeRaw`DELETE FROM public."User" WHERE id = ${id}::uuid`, prisma.$executeRaw`DELETE FROM auth.users WHERE id = ${id}::uuid`,
      ]);
    }
  }
});
