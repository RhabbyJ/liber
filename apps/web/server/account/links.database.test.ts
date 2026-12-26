import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", async () => (await import("./supabase.test-helper")).headersMock);
vi.mock("../supabase", async () => (await import("./supabase.test-helper")).supabaseMock);
vi.mock("@supabase/supabase-js", async () => (await import("./supabase.test-helper")).clientMock);
vi.mock("./limits", async (original) => ({ ...await original<typeof import("./limits")>(), evenly: async () => undefined }));

import type { Tx } from "../core/db";
import { form, undone } from "../test/database";
import { submitForgot, submitLink, submitLogIn, submitNewPassword, submitSignUp } from "./actions";
import { logOut } from "./door";
import { enterByReturnedCode, openedLink, signedUpHere } from "./links";
import { account, browser, freshSupabase, goes, mailTo, returnLink, supabase } from "./supabase.test-helper";
import { linkBehind, sealLink } from "./tokens";

const EMAIL = "maya.links@liber.test";
const EVE = "eve.links@liber.test";
const PASSWORD = "seven green doors";

const signUp = (fields: Record<string, string> = {}) => goes(() => submitSignUp(null, form({ email: EMAIL, name: "Maya Rivera", password: PASSWORD, role: "buyer", ...fields })));
/** Somebody opens the newest link: this is what its page puts into the form. */
const page = async (type: "recovery" | "signup" = "signup", email = EMAIL) => sealLink((await linkBehind(mailTo(email)!.token, type))!);
const open = (link: string, password?: string) => goes(() => submitLink(null, form({ link, ...(password === undefined ? {} : { password }) })));
const choose = (link: string, password: string) => goes(() => submitNewPassword(null, form({ link, password })));
const isConfirmed = async (tx: Tx, email = EMAIL) => (await tx.$queryRaw<{ yes: boolean }[]>`SELECT email_confirmed_at IS NOT NULL AS yes FROM auth.users WHERE email = ${email}`)[0]?.yes;

beforeEach(freshSupabase);

describe("the link of a sign-up", () => {
  it("is not used up by looking at it", () => undone(async (tx) => {
    const here = browser();
    await here(() => signUp());
    const { token } = mailTo(EMAIL)!;
    for (let look = 0; look < 3; look += 1) expect(await linkBehind(token, "signup")).toMatchObject({ kind: "signup", sentTo: EMAIL });
    expect(await isConfirmed(tx)).toBe(false);
    const link = await page();
    expect(await here(() => open(link))).toBe("/buyer/profile");
    expect(await linkBehind(token, "signup")).toBeNull();
    // Its page still stands open in another tab, and asks this browser for no password.
    expect(await here(() => open(link))).toBe("/buyer/profile");
    await here(logOut);
    expect(await here(() => open(link))).toBe("/auth/confirm");
    expect(here.session()).toBeNull();
  }));

  it("asks for the password in any other browser", () => undone(async (tx) => {
    const [laptop, phone] = [browser(), browser()];
    await laptop(() => signUp());
    const link = await page();
    expect(await phone(() => open(link, " "))).toMatchObject({ errors: { password: "Enter your password." } });
    expect(await phone(() => open(link, "not the right one"))).toMatchObject({ errors: { password: "That's not the password you signed up with." } });
    expect(await isConfirmed(tx)).toBe(false);
    expect(await phone(() => open(link, PASSWORD))).toBe("/buyer/profile");
    expect(phone.session()).not.toBeNull();
  }));

  it("never puts somebody into the account of whoever sent it to them", () => undone(async () => {
    const [eve, maya] = [browser(), browser()];
    await eve(() => signUp({ email: EVE, name: "Eve Stranger", password: "a trap for others" }));
    // Maya has a sign-up of her own open, and still is not taken into Eve's account.
    await maya(() => signUp());
    const link = await page("signup", EVE);
    expect(await maya(async () => signedUpHere((await linkBehind(mailTo(EVE)!.token, "signup"))!))).toBeNull();
    // Not even with a form that says nothing about a password.
    expect(await maya(() => open(link))).toBe("/auth/confirm");
    expect(await maya(() => open(link, PASSWORD))).toMatchObject({ code: "INVALID" });
    expect(maya.session()).toBeNull();
  }));

  it("lets the owner choose a password when a stranger signed up again in between", () => undone(async (tx) => {
    const [owner, stranger] = [browser(), browser()];
    await owner(() => signUp());
    await stranger(() => signUp({ name: "Eve Stranger", password: "a stranger's password", role: "seller" }));
    const link = await page();
    const strangerLogsIn = () => stranger(() => goes(() => submitLogIn(null, form({ email: EMAIL, password: "a stranger's password" }))));
    // Not even in the moment in which the link confirms the address.
    let answer: unknown;
    supabase.meanwhile.verifyOtp = async () => { answer = await strangerLogsIn(); };
    expect(await owner(() => open(link))).toBe("/reset-password");
    expect(answer).toMatchObject({ code: "INVALID" });
    expect(await tx.user.findUnique({ select: { name: true, roles: true }, where: { email: EMAIL } })).toEqual({ name: "Maya Rivera", roles: ["BUYER"] });
    expect(await strangerLogsIn()).toMatchObject({ code: "INVALID" });
    expect(stranger.session()).toBeNull();
  }));

  it("works for an hour, and only as what it is", () => undone(async (tx) => {
    const here = browser();
    await here(() => signUp());
    const { token } = mailTo(EMAIL)!;
    const link = await page();
    expect(await linkBehind(token, "recovery")).toBeNull();
    expect(await linkBehind(token, "email_change")).toBeNull();
    expect(await linkBehind(token, "constructor")).toBeNull();
    expect(await linkBehind(`${token}' OR 1=1 --`, "signup")).toBeNull();
    expect(await linkBehind([token], "signup")).toBeNull();
    await tx.$executeRaw`UPDATE auth.one_time_tokens SET created_at = created_at - interval '61 minutes' WHERE token_hash = ${token}`;
    expect(await linkBehind(token, "signup")).toBeNull();
    expect(await here(() => open(link))).toMatchObject({ code: "OLD_LINK", message: "This link was already used, or it's too old." });
    expect(await here(() => open(token))).toMatchObject({ code: "OLD_LINK" });
  }));

  it("can't be found by trying: an hour has sixty looks, and the right one is no exception", () => undone(async () => {
    await browser()(() => signUp());
    const { token } = mailTo(EMAIL)!;
    const look = (guess: string, address = "10.0.0.1") => openedLink({ token: guess, type: "signup" }, { address });
    for (let guess = 0; guess < 60; guess += 1) expect(await look(`pkce_${String(guess).padStart(56, "0")}`)).toBeNull();
    await expect(look(token)).rejects.toMatchObject({ code: "RATE_LIMITED", message: expect.stringMatching(/^Wait .+, or type the code from the email\.$/) });
    // Whoever opens it at home is not kept out by that, and a page without a link counts nothing.
    expect(await look(token, "10.0.0.2")).toMatchObject({ kind: "signup" });
    expect(await look("")).toBeNull();
  }));
});

describe("the link for a new password", () => {
  it("works in any browser, and still does after a refused password", () => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD });
    const [asked, other] = [browser(), browser()];
    await asked(() => goes(() => submitForgot(null, form({ email: EMAIL }))));
    const { token } = mailTo(EMAIL)!;
    const link = await page("recovery");
    expect(await other(() => choose(link, "too short"))).toMatchObject({ errors: { password: "Use at least 12 characters." } });
    expect(await linkBehind(token, "recovery")).not.toBeNull();
    // Supabase refuses this one only after the link was used.
    expect(await other(() => choose(link, "password password"))).toMatchObject({ errors: { password: expect.stringContaining("leaked") } });
    expect(await linkBehind(token, "recovery")).toBeNull();
    expect(await other(() => choose(link, "nine blue windows"))).toBe("/buyer/profile");
    expect(other.session()).toBe(id);
    // The browser that asked, and anybody who finds the page open later.
    expect(await asked(() => choose(link, "ten red chimneys!"))).toMatchObject({ code: "OLD_LINK" });
    expect(await other(() => choose(link, "ten red chimneys!"))).toMatchObject({ code: "OLD_LINK" });
  }));

  it("tells a suspended person why", () => undone(async (tx) => {
    await account(tx, { banned: true, email: EMAIL, password: PASSWORD });
    const here = browser();
    await here(() => goes(() => submitForgot(null, form({ email: EMAIL }))));
    const link = await page("recovery");
    expect(await here(() => choose(link, "nine blue windows"))).toMatchObject({ code: "SUSPENDED", message: expect.stringContaining("Asked buyers for money") });
    expect(here.session()).toBeNull();
  }));
});

describe("a link of Supabase's own templates", () => {
  const back = (code: string) => goes(() => enterByReturnedCode(code));

  it("logs in the browser that asked for it, once, and nobody it was sent to", () => undone(async (tx) => {
    const [eve, maya] = [browser(), browser()];
    const id = await account(tx, { confirmed: false, email: EVE, name: "Eve Stranger", password: PASSWORD, roles: ["SELLER"] });
    const code = returnLink(eve.cookies, id);
    expect(await maya(() => back(code))).toBeNull();
    expect(maya.session()).toBeNull();
    expect(await eve(() => back(code))).toBe("/seller/properties/new");
    expect(eve.session()).toBe(id);
    expect(await eve(() => back(code))).toBeNull();
  }));

  it("leaves nothing of a stranger who signed up with the address before", () => undone(async (tx) => {
    const [here, stranger] = [browser(), browser()];
    const id = await account(tx, { confirmed: false, email: EMAIL, name: "Eve Stranger", password: "a stranger's password", roles: ["SELLER"] });
    const strangerLogsIn = () => stranger(() => goes(() => submitLogIn(null, form({ email: EMAIL, password: "a stranger's password" }))));
    // Supabase's own link confirms the address before we hear of it, so the stranger can be faster.
    await tx.$executeRaw`UPDATE auth.users SET email_confirmed_at = now() WHERE id = ${id}::uuid`;
    expect(await strangerLogsIn()).toBe("/seller/properties");
    expect(await here(() => back(returnLink(here.cookies, id, "recovery")))).toBe("/reset-password");
    expect(await strangerLogsIn()).toMatchObject({ code: "INVALID" });
    expect(await tx.$queryRaw`SELECT count(*)::int AS sessions FROM auth.sessions WHERE user_id = ${id}::uuid`).toEqual([{ sessions: 1 }]);
    expect(await tx.user.findUnique({ select: { name: true, roles: true }, where: { id } })).toEqual({ name: "", roles: [] });
    expect(await here(() => goes(() => submitNewPassword(null, form({ password: "nine blue windows" }))))).toBe("/account");
  }));

  it("changes nothing about an account in use, whatever this browser has signed up with", () => undone(async (tx) => {
    const here = browser();
    const id = await account(tx, { email: EMAIL, password: PASSWORD });
    expect(await here(() => signUp({ name: "Another Name", password: "not the right one", role: "both" }))).toBe("/signup/verify");
    expect(await here(() => back(returnLink(here.cookies, id)))).toBe("/buyer/profile");
    expect(await tx.user.findUnique({ select: { name: true, roles: true, sellerAccess: true }, where: { id } })).toEqual({ name: "Maya Rivera", roles: ["BUYER"], sellerAccess: null });
    expect(await browser()(() => goes(() => submitLogIn(null, form({ email: EMAIL, password: PASSWORD }))))).toBe("/buyer/profile");
  }));

  it("finishes the sign-up of this browser", () => undone(async (tx) => {
    const here = browser();
    await here(() => signUp({ role: "both" }));
    const { id } = (await tx.user.findUnique({ select: { id: true }, where: { email: EMAIL } }))!;
    expect(await here(() => back(returnLink(here.cookies, id)))).toBe("/buyer/profile");
    expect(await tx.user.findUnique({ select: { name: true, roles: true }, where: { id } })).toEqual({ name: "Maya Rivera", roles: ["BUYER", "SELLER"] });
  }));

  it("lets nobody in who is suspended, and says why", () => undone(async (tx) => {
    const here = browser();
    const id = await account(tx, { banned: true, email: EMAIL, password: PASSWORD });
    await expect(here(() => back(returnLink(here.cookies, id)))).rejects.toMatchObject({ code: "SUSPENDED", message: expect.stringContaining("Asked buyers for money") });
    expect(here.session()).toBeNull();
  }));

  it("leads to a new password when that is what it was for", () => undone(async (tx) => {
    const here = browser();
    const id = await account(tx, { email: EMAIL, password: PASSWORD });
    expect(await here(() => back(returnLink(here.cookies, id, "recovery")))).toBe("/reset-password");
    expect(await here(() => goes(() => submitNewPassword(null, form({ password: "nine blue windows" }))))).toBe("/buyer/profile");
  }));
});
