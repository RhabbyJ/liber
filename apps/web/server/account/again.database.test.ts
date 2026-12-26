import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", async () => (await import("./supabase.test-helper")).headersMock);
vi.mock("../supabase", async () => (await import("./supabase.test-helper")).supabaseMock);
vi.mock("@supabase/supabase-js", async () => (await import("./supabase.test-helper")).clientMock);
vi.mock("./limits", async (original) => ({ ...await original<typeof import("./limits")>(), evenly: async () => undefined }));

import ConfirmPage from "../../app/auth/confirm/page";
import { FLASH_COOKIE } from "../../lib/flash";
import type { Tx } from "../core/db";
import { as, form, undone } from "../test/database";
import { correctEmail, resendCode, submitAddressLink, submitCode, submitForgot, submitLink, submitLogIn, submitNewPassword, submitSignUp } from "./actions";
import { chooseRole, confirmEmailChange, resendEmailCodes, saveName, savePassword, startEmailChange } from "./settings";
import { account, again, browser, freshSupabase, goes, later, mailTo, supabase } from "./supabase.test-helper";
import { linkBehind, sealLink } from "./tokens";

const EMAIL = "maya.again@liber.test";
const OTHER = "maya.other.again@liber.test";
const PASSWORD = "seven green doors";
const NEW = "nine blue windows";
const SIGNUP = { email: EMAIL, name: "Maya Rivera", password: PASSWORD, role: "seller" };

type Person = ReturnType<typeof browser>;
type Send = (previous: null, form: FormData) => Promise<unknown>;
const send = (who: Person, action: Send, fields = {}) => who(() => goes(() => action(null, form(fields))));
const sendAgain = (who: Person, action: Send, fields = {}) => again(who, () => goes(() => action(null, form(fields))));
const page = async (type: string, email = EMAIL) => sealLink((await linkBehind(mailTo(email)!.token, type))!);
const said = (who: Person) => who.cookies.get(FLASH_COOKIE) ?? null;
const sessions = async (tx: Tx, id: string) => (await tx.$queryRaw<[{ n: number }]>`SELECT count(*)::int AS n FROM auth.sessions WHERE user_id = ${id}::uuid`)[0].n;

beforeEach(freshSupabase);

// An answer can get lost, and then the same form arrives again. What worked must not come back as an error.
describe("the same form again, from somebody new", () => {
  it("signing up sends one code, and correcting the address another one", () => undone(async (tx) => {
    const here = browser();
    expect(await sendAgain(here, submitSignUp, SIGNUP)).toBe("/signup/verify");
    expect(supabase.mails).toHaveLength(1);
    expect(await sendAgain(here, correctEmail, { email: OTHER, from: EMAIL })).toEqual({ message: `Sent to ${OTHER}.`, ok: true });
    expect(supabase.mails).toHaveLength(2);
    await later(tx);
    expect(await sendAgain(here, resendCode)).toMatchObject({ ok: true });
    expect(supabase.mails).toHaveLength(3);
    expect(await sendAgain(here, submitCode, { code: mailTo(OTHER)!.code })).toBe("/seller/properties/new");
    expect(here.session()).not.toBeNull();
    expect(await tx.user.findMany({ select: { name: true, roles: true }, where: { email: { in: [EMAIL, OTHER] } } })).toEqual([{ name: "Maya Rivera", roles: ["SELLER"] }]);
  }));

  it("signing up without a confirmation is not mistaken for coming back", () => undone(async () => {
    supabase.confirmsAtOnce = true;
    const here = browser();
    expect(await sendAgain(here, submitSignUp, SIGNUP)).toBe("/seller/properties/new");
    expect(said(here)).toBeNull();
  }));

  it("the link confirms, here and in another browser", () => undone(async () => {
    const [here, phone] = [browser(), browser()];
    await send(here, submitSignUp, SIGNUP);
    expect(await sendAgain(here, submitLink, { link: await page("signup") })).toBe("/seller/properties/new");
    await send(here, submitSignUp, { ...SIGNUP, email: OTHER });
    expect(await sendAgain(phone, submitLink, { link: await page("signup", OTHER), password: PASSWORD })).toBe("/seller/properties/new");
    expect([here.session(), phone.session()]).not.toContain(null);
  }));

  it("what an account is for", () => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, name: "", password: PASSWORD, roles: [] });
    expect(await again(browser(), () => as(id, () => chooseRole(null, form({ name: "Maya Rivera", role: "buyer" }))))).toEqual({ next: "/buyer/profile", ok: true });
  }));
});

describe("the same form again, from somebody who forgot the password", () => {
  it.each(["code", "link"])("asking and choosing a new one with the %s", (by) => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD });
    const here = browser();
    expect(await sendAgain(here, submitForgot, { email: EMAIL })).toBe("/forgot-password/verify");
    expect(supabase.mails).toHaveLength(1);
    const link = by === "link" ? { link: await page("recovery") } : {};
    if (by === "code") expect(await sendAgain(here, submitCode, { code: mailTo(EMAIL)!.code })).toBe("/reset-password");
    expect(await sendAgain(here, submitNewPassword, { ...link, password: NEW })).toBe("/buyer/profile");
    expect(said(here)).toBe("Your new password is saved.");
    // No session is left over from the answers that got lost.
    expect([here.session(), await sessions(tx, id)]).toEqual([id, 1]);
    await later(tx);
    expect(await send(browser(), submitLogIn, { email: EMAIL, password: NEW })).toBe("/buyer/profile");
    expect(await send(browser(), submitLogIn, { email: EMAIL, password: PASSWORD })).toMatchObject({ code: "INVALID" });
    // The form is no way around the old password for whoever sits at this computer now.
    expect(await send(here, submitNewPassword, { ...link, password: "ten red chimneys!" })).toMatchObject({ code: by === "code" ? "TOO_LATE" : "OLD_LINK" });
  }));

  it("the page of the link keeps its form when the password is refused, although the link is used up", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    const here = browser();
    await send(here, submitForgot, { email: EMAIL });
    const token_hash = mailTo(EMAIL)!.token;
    const shown = (who: Person) => who(async () => (await ConfirmPage({ searchParams: Promise.resolve({ token_hash, type: "recovery" }) })) as ReactElement<{ email?: string; link?: string }>);
    const [before, link] = [await shown(here), await page("recovery")];
    expect(before.props).toEqual({ email: EMAIL, link: expect.any(String) });
    expect(await send(here, submitNewPassword, { link, password: "password password" })).toMatchObject({ code: "INVALID", errors: { password: expect.any(String) } });
    const after = await shown(here);
    // The same part of the page, so what was typed stays.
    expect([after.type, after.props]).toEqual([before.type, { email: EMAIL }]);
    expect((await shown(browser())).type).not.toBe(before.type);
    expect(await send(here, submitNewPassword, { password: NEW })).toBe("/buyer/profile");
  }));

  it("the same code in another browser is worth nothing once the password is chosen", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    const [here, other] = [browser(), browser()];
    await send(here, submitForgot, { email: EMAIL });
    await send(other, submitForgot, { email: EMAIL });
    const { code } = mailTo(EMAIL)!;
    expect([await send(here, submitCode, { code }), await send(other, submitCode, { code })]).toEqual(["/reset-password", "/reset-password"]);
    expect(await send(here, submitNewPassword, { password: NEW })).toBe("/buyer/profile");
    expect(await send(other, submitNewPassword, { password: "ten red chimneys!" })).toMatchObject({ code: "TOO_LATE" });
    expect(await send(other, submitCode, { code })).toMatchObject({ code: "INVALID" });
    expect(other.session()).toBeNull();
  }));
});

describe("the same form again, on the account page", () => {
  const signedIn = async (tx: Tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD });
    const here = browser();
    await send(here, submitLogIn, { email: EMAIL, password: PASSWORD });
    return { change: (action: Send, fields = {}) => again(here, () => as(id, () => goes(() => action(null, form(fields))))), here, id };
  };

  it("name and password", () => undone(async (tx) => {
    const { change, here, id } = await signedIn(tx);
    expect(await change(saveName, { name: "Maya Rivera-Cruz" })).toMatchObject({ ok: true });
    await send(browser(), submitLogIn, { email: EMAIL, password: PASSWORD });
    expect(await change(savePassword, { current: PASSWORD, password: NEW })).toMatchObject({ ok: true });
    expect([here.session(), await sessions(tx, id)]).toEqual([id, 1]);
    // A wrong old password stays wrong, whatever the new one is.
    await later(tx);
    expect(await change(savePassword, { current: "a wrong one", password: "ten red chimneys!" })).toMatchObject({ code: "INVALID" });
  }));

  it("a new address by code", () => undone(async (tx) => {
    const { change, id } = await signedIn(tx);
    expect(await change(startEmailChange, { current: PASSWORD, email: OTHER })).toEqual({ ok: true });
    expect(supabase.mails).toHaveLength(2);
    await later(tx);
    expect(await change(resendEmailCodes)).toMatchObject({ ok: true });
    expect(supabase.mails).toHaveLength(4);
    expect(await change(confirmEmailChange, { old: mailTo(EMAIL)!.code, to: OTHER })).toEqual({ ok: true });
    expect(await change(confirmEmailChange, { new: mailTo(OTHER)!.code, to: OTHER })).toEqual({ message: `Your email is now ${OTHER}.`, ok: true });
    expect(await tx.user.findUnique({ select: { email: true }, where: { id } })).toEqual({ email: OTHER });
  }));

  it("a new address by link", () => undone(async (tx) => {
    const { change, here } = await signedIn(tx);
    await change(startEmailChange, { current: PASSWORD, email: OTHER });
    const [old, fresh] = [await page("email_change"), await page("email_change", OTHER)];
    expect(await sendAgain(browser(), submitAddressLink, { link: fresh })).toBe("/auth/confirm?left=1");
    expect(await sendAgain(here, submitAddressLink, { link: old })).toBe("/account");
    expect(said(here)).toBe("Your email address is changed.");
  }));
});
