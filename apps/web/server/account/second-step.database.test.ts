import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.unmock("../session");
vi.mock("next/headers", async () => (await import("./supabase.test-helper")).headersMock);
vi.mock("../supabase", async () => (await import("./supabase.test-helper")).supabaseMock);
vi.mock("@supabase/supabase-js", async () => (await import("./supabase.test-helper")).clientMock);

import { removeAdmin, resetLoginCode } from "../admin/accounts";
import { action } from "../core/action";
import type { Tx } from "../core/db";
import { getSessionUser, requireSessionRole } from "../session";
import { form, person, undone } from "../test/database";
import { submitLogIn } from "./actions";
import { changePassword } from "./passwords";
import { enterLoginCode, setUpLoginCode, startEmailChange } from "./settings";
import { account, browser, freshSupabase, goes, LOGIN_CODE } from "./supabase.test-helper";

beforeEach(freshSupabase);
afterEach(() => vi.unstubAllEnvs());

const PASSWORD = "a long enough password";
const EMAIL = "avery@code.test";
const adminOnly = action({ input: z.object({}), name: "test.admin", role: "ADMIN" }, async () => ({ message: "done" }));
const code = (digits: string) => () => enterLoginCode(null, form({ code: digits, next: "/admin/people" }));

/** An admin who has logged in with their password, and nothing else. */
async function halfway(tx: Tx, roles: ("ADMIN" | "BUYER")[] = ["ADMIN"]) {
  const id = await account(tx, { email: EMAIL, name: "Avery Quinn", password: PASSWORD, roles });
  const avery = browser();
  const logIn = (who = avery, password = PASSWORD) => who(() => goes(() => submitLogIn(null, form({ email: EMAIL, password }))));
  expect(await logIn()).toBe(roles.includes("BUYER") ? "/buyer/profile" : "/admin");
  return { avery, id, logIn };
}

describe("an admin's login code", () => {
  it("has to be set up before the admin role counts, and is asked for with every login after that", () => undone(async (tx) => {
    const { avery, id, logIn } = await halfway(tx);
    const elsewhere = browser();
    await logIn(elsewhere);
    expect(await avery(getSessionUser)).toMatchObject({ adminStep: "SET_UP", roles: [] });
    expect(await avery(() => goes(() => requireSessionRole("ADMIN", "/admin/people")))).toBe("/login/code?next=%2Fadmin%2Fpeople");
    expect(await avery(() => adminOnly(null, form({})))).toMatchObject({ code: "NOT_FOUND", ok: false });

    expect(await avery(code(LOGIN_CODE))).toMatchObject({ message: "Scan the picture first, then enter the code.", ok: false });
    // Begun twice: only the newer picture counts.
    await avery(() => setUpLoginCode(null, form({})));
    expect(await avery(() => setUpLoginCode(null, form({})))).toMatchObject({ data: { secret: "SECRET" }, ok: true });
    expect(await avery(code("654321"))).toMatchObject({ errors: { code: expect.stringContaining("not the code") }, ok: false });
    expect(await avery(code("12 34"))).toMatchObject({ errors: { code: "Enter all 6 digits." }, ok: false });
    expect(await avery(getSessionUser)).toMatchObject({ roles: [] });
    expect(await avery(code(LOGIN_CODE))).toEqual({ next: "/admin/people", ok: true });
    const me = await avery(getSessionUser);
    expect([me!.roles, me!.adminStep]).toEqual([["ADMIN"], undefined]);
    expect(await avery(() => adminOnly(null, form({})))).toMatchObject({ ok: true });
    expect(await avery(code(LOGIN_CODE))).toMatchObject({ ok: true }); // the same form twice
    expect(await avery(() => setUpLoginCode(null, form({})))).toMatchObject({ code: "CONFLICT", ok: false });

    // Logged in with the password alone before that, and now anew.
    expect(await elsewhere(getSessionUser)).toBeNull();
    await logIn(elsewhere);
    expect(await elsewhere(getSessionUser)).toMatchObject({ adminStep: "ENTER", roles: [] });
    expect(await elsewhere(() => setUpLoginCode(null, form({})))).toMatchObject({ code: "CONFLICT", ok: false });
    expect(await elsewhere(code(LOGIN_CODE))).toMatchObject({ ok: true });
    expect(await avery(getSessionUser)).toMatchObject({ roles: ["ADMIN"] });
    expect(await tx.notification.findMany({ select: { type: true }, where: { userId: id } })).toEqual([{ type: "ADMIN_CODE_ADDED" }]);
  }));

  it("does not stand in the way of what else the account is for", () => undone(async (tx) => {
    const { avery } = await halfway(tx, ["BUYER", "ADMIN"]);
    expect(await avery(getSessionUser)).toMatchObject({ adminStep: "SET_UP", roles: ["BUYER"] });
    expect(await avery(() => requireSessionRole("BUYER", "/buyer/profile"))).toMatchObject({ roles: ["BUYER"] });
  }));

  it("is not asked for while everybody is an admin for testing", () => undone(async (tx) => {
    vi.stubEnv("LIBER_PRODUCTION_TESTING_MODE", "enabled-until-launch");
    const { avery } = await halfway(tx);
    expect(await avery(getSessionUser)).toMatchObject({ roles: expect.arrayContaining(["ADMIN"]) });
  }));

  it("is reset by another admin only, who logs them out everywhere, and goes with the role", () => undone(async (tx) => {
    const { avery, id, logIn } = await halfway(tx);
    const other = await person(tx, ["ADMIN"], "Robin Other");
    await avery(() => setUpLoginCode(null, form({})));
    await avery(code(LOGIN_CODE));
    await expect(resetLoginCode(id, id)).rejects.toMatchObject({ code: "INVALID" });
    await resetLoginCode(other, id);
    expect(await avery(getSessionUser)).toBeNull();
    await logIn();
    expect(await avery(getSessionUser)).toMatchObject({ adminStep: "SET_UP" });
    await avery(() => setUpLoginCode(null, form({})));
    await avery(code(LOGIN_CODE));
    await removeAdmin(other, id);
    expect(await tx.$queryRaw`SELECT 1 FROM auth.mfa_factors WHERE user_id = ${id}::uuid`).toEqual([]);
    expect(await tx.adminAuditLog.findMany({ orderBy: { createdAt: "asc" }, select: { action: true }, where: { targetId: id } })).toEqual(
      ["admin.code_added", "admin.code_reset", "admin.code_added", "admin.removed"].map((action) => ({ action })));
  }));

  it("does not keep its owner from a new password, which still opens no admin page", () => undone(async (tx) => {
    const { avery, id, logIn } = await halfway(tx, ["BUYER", "ADMIN"]);
    await avery(() => setUpLoginCode(null, form({})));
    await avery(code(LOGIN_CODE));
    const elsewhere = browser();
    await logIn(elsewhere);
    await elsewhere(() => changePassword({ current: PASSWORD, email: EMAIL, password: "another long password", userId: id }, { address: "10.0.0.1" }));
    expect(await elsewhere(getSessionUser)).toMatchObject({ adminStep: "ENTER", roles: ["BUYER"] });
    expect(await avery(getSessionUser)).toBeNull();
    expect(await elsewhere(() => startEmailChange(null, form({ current: "another long password", email: "new@code.test" })))).toMatchObject({ message: expect.stringContaining("login code first"), ok: false });
  }));
});
