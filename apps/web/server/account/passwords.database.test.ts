import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", async () => (await import("./supabase.test-helper")).headersMock);
vi.mock("../supabase", async () => (await import("./supabase.test-helper")).supabaseMock);
vi.mock("@supabase/supabase-js", async () => (await import("./supabase.test-helper")).clientMock);
vi.mock("./limits", async (original) => ({ ...await original<typeof import("./limits")>(), evenly: async () => undefined }));

import type { Tx } from "../core/db";
import { form, undone } from "../test/database";
import { resendCode, submitCode, submitForgot, submitLogIn, submitNewPassword, submitSignUp } from "./actions";
import { logOut } from "./door";
import { account, browser, freshSupabase, goes, later, mailTo, supabase } from "./supabase.test-helper";

const EMAIL = "maya.password@liber.test";
const PASSWORD = "seven green doors";
const NEW = "nine blue windows";

const logIn = (fields: Record<string, string> = {}) => goes(() => submitLogIn(null, form({ email: EMAIL, password: PASSWORD, ...fields })));
const forgot = (email = EMAIL, next = "") => goes(() => submitForgot(null, form({ email, next })));
const enterCode = (code: string) => goes(() => submitCode(null, form({ code })));
const choose = (password: string) => goes(() => submitNewPassword(null, form({ password })));
const forgetLimits = (tx: Tx) => tx.$executeRaw`DELETE FROM app_private.rate_limit_buckets`;
const sessions = async (tx: Tx, id: string) => (await tx.$queryRaw<[{ n: number }]>`SELECT count(*)::int AS n FROM auth.sessions WHERE user_id = ${id}::uuid`)[0].n;

beforeEach(() => {
  freshSupabase();
  vi.stubEnv("LIBER_SUPPORT_EMAIL", "help@liber.test");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("logging out", () => {
  it("ends this device only, also while Supabase is away", () => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD, roles: ["BUYER"] });
    const [here, there, elsewhere] = [browser(), browser(), browser()];
    for (const device of [here, there, elsewhere]) await device(() => logIn());
    await here(logOut);
    expect([here.session(), there.session(), await sessions(tx, id)]).toEqual([null, id, 2]);
    supabase.isDown = true;
    await there(logOut);
    expect(await sessions(tx, id)).toBe(1);
  }));

  it("leaves nothing for the next person to go on with", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    const here = browser();
    await here(() => forgot());
    await here(() => enterCode(mailTo(EMAIL)!.code));
    await here(logOut);
    expect(await here(() => choose(NEW))).toMatchObject({ code: "TOO_LATE" });
    expect([...here.cookies.keys()].filter((name) => /code|password/.test(name))).toEqual([]);
  }));
});

describe("logging in", () => {
  it("leads to where they were going or to their own start", () => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD, roles: ["SELLER"] });
    const here = browser();
    expect(await here(() => logIn({ email: ` ${EMAIL.toUpperCase()} `, password: ` ${PASSWORD}` }))).toBe("/seller/properties");
    expect(here.session()).toBe(id);
    expect(await tx.sellerAccess.findUnique({ select: { status: true }, where: { userId: id } })).toEqual({ status: "PENDING" });
    expect(await browser()(() => logIn({ next: "/buyers/abc" }))).toBe("/buyers/abc");
    for (const next of ["https://evil.example", "//evil.example", "/\t/evil.example", "/login"]) {
      await forgetLimits(tx);
      expect(await browser()(() => logIn({ next }))).toBe("/seller/properties");
    }
  }));

  it("puts the page they are let in to in the place of the form, so Back does not lead there again", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    await account(tx, { confirmed: false, email: "nora.password@liber.test", password: PASSWORD });
    const how = (email: string) => browser()(() => submitLogIn(null, form({ email, password: PASSWORD })).then(() => "", ({ digest }: { digest: string }) => digest));
    expect(await how(EMAIL)).toBe("NEXT_REDIRECT;replace;/buyer/profile;307;");
    // From the code page they may want to go back and correct something.
    expect(await how("nora.password@liber.test")).toBe("NEXT_REDIRECT;push;/signup/verify;307;");
  }));

  it("says the same to a wrong password and to an address without an account", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    const wrong = { code: "INVALID", errors: { password: "Wrong email or password." }, message: "Wrong email or password.", ok: false };
    expect(await browser()(() => logIn({ password: "a wrong one" }))).toEqual(wrong);
    expect(await browser()(() => logIn({ email: "nobody@liber.test" }))).toEqual(wrong);
  }));

  it("tells a suspended person why, once the password is right, and nobody else", () => undone(async (tx) => {
    await account(tx, { banned: true, email: EMAIL, password: PASSWORD });
    const here = browser();
    expect(await here(() => logIn({ password: "a wrong one" }))).toMatchObject({ code: "INVALID", message: "Wrong email or password." });
    expect(await here(() => logIn())).toMatchObject({
      code: "SUSPENDED", message: "This account is suspended. Reason: Asked buyers for money. Write to help@liber.test.",
    });
    expect(here.session()).toBeNull();
  }));

  it("stops a person whom LiberDoor suspended before Supabase heard of it", () => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD });
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id } });
    const here = browser();
    expect(await here(() => logIn())).toMatchObject({ code: "SUSPENDED", message: "This account is suspended. Write to help@liber.test." });
    expect(here.session()).toBeNull();
    expect(await sessions(tx, id)).toBe(0);
  }));

  it("never lets an identity into a person with another address", () => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD });
    await tx.user.update({ data: { email: "somebody.else@liber.test" }, where: { id } });
    const here = browser();
    expect(await here(() => logIn())).toMatchObject({ code: "NEEDS_CHECK" });
    expect(here.session()).toBeNull();
  }));

  it("goes on with a sign-up that was never confirmed, and keeps a code that still works", () => undone(async (tx) => {
    const [laptop, phone] = [browser(), browser()];
    await laptop(() => goes(() => submitSignUp(null, form({ email: EMAIL, name: "Maya Rivera", password: PASSWORD, role: "seller" }))));
    const { code } = mailTo(EMAIL)!;
    expect(await phone(() => logIn({ password: "a wrong one" }))).toMatchObject({ code: "INVALID" });
    expect(await phone(() => logIn({ next: "/messages" }))).toBe("/signup/verify");
    expect(supabase.mails).toHaveLength(1);
    expect(await phone(() => enterCode(code))).toBe("/messages");

    await tx.$executeRaw`UPDATE auth.users SET email_confirmed_at = NULL, confirmation_sent_at = now() - interval '61 minutes' WHERE email = ${EMAIL}`;
    expect(await laptop(() => logIn())).toBe("/signup/verify");
    expect(supabase.mails).toHaveLength(2);
    expect(await laptop(() => enterCode(mailTo(EMAIL)!.code))).toBe("/seller/properties/new");
  }));

  it("does not blame the password for an outage", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    supabase.isDown = true;
    expect(await browser()(() => logIn())).toMatchObject({ code: "UNAVAILABLE", errors: undefined, message: "LiberDoor can't be reached right now. Try again in a minute." });
  }));

  it("stops guessing, and never keeps the owner out with it", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    const [owner, guesser] = [browser(), browser()];
    await owner(() => logIn());
    for (let attempt = 0; attempt < 5; attempt += 1) await guesser(() => logIn({ password: `guess ${attempt}` }));
    // The right one, too: the tries are counted, not the mistakes.
    expect(await guesser(() => logIn())).toMatchObject({ code: "RATE_LIMITED", message: expect.stringMatching(/^Too many tries\. Wait .+, or set a new password\.$/) });
    // Guesses from everywhere: a browser the owner has used before is still let in.
    await tx.$executeRaw`DELETE FROM app_private.rate_limit_buckets WHERE namespace <> 'login-address'`;
    await tx.$executeRaw`UPDATE app_private.rate_limit_buckets SET hit_count = 50`;
    expect(await guesser(() => logIn())).toMatchObject({ code: "RATE_LIMITED" });
    expect(await owner(() => logIn())).toBe("/buyer/profile");
  }));

  it("never lets one guesser alone keep the owner out of a new browser", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    const guesser = browser();
    for (let minute = 0; minute < 12; minute += 1) {
      for (let attempt = 0; attempt < 5; attempt += 1) await guesser(() => logIn({ password: `guess ${minute} ${attempt}` }));
      await later(tx);
    }
    expect(await browser({ far: true })(() => logIn())).toBe("/buyer/profile");
  }));
});

describe("a forgotten password", () => {
  it("takes a code and the new password, and logs everybody else out", () => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD, roles: ["SELLER"] });
    const [old, here] = [browser(), browser()];
    await old(() => logIn());
    expect(await here(() => forgot())).toBe("/forgot-password/verify");
    expect(await here(() => choose(NEW))).toMatchObject({ code: "TOO_LATE" });
    expect(await here(() => enterCode(mailTo(EMAIL)!.code))).toBe("/reset-password");
    expect(await here(() => choose("too short"))).toMatchObject({ errors: { password: "Use at least 12 characters." } });
    expect(await here(() => choose("password password"))).toMatchObject({ errors: { password: expect.stringContaining("leaked") } });
    expect(await here(() => choose(NEW))).toBe("/seller/properties");
    expect(here.session()).toBe(id);
    expect(await sessions(tx, id)).toBe(1);
    expect(await old(() => logIn())).toMatchObject({ code: "INVALID" });
    expect(await old(() => logIn({ password: NEW }))).toBe("/seller/properties");
    // Once chosen it is over: the same browser needs a new code for another one.
    expect(await here(() => choose(PASSWORD))).toMatchObject({ code: "TOO_LATE" });
  }));

  it("goes on to where they were going", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    const here = browser();
    await here(() => forgot(EMAIL, "/messages"));
    await here(() => enterCode(mailTo(EMAIL)!.code));
    expect(await here(() => choose(NEW))).toBe("/messages");
  }));

  it("keeps the old password when that is what they type", () => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD });
    const [other, here] = [browser(), browser()];
    await other(() => logIn());
    await here(() => forgot());
    await here(() => enterCode(mailTo(EMAIL)!.code));
    expect(await here(() => choose(PASSWORD))).toBe("/buyer/profile");
    expect(await sessions(tx, id)).toBe(1);
  }));

  it("looks the same for an address without an account, also when mail can't be sent", () => undone(async () => {
    const here = browser();
    expect(await here(() => forgot("nobody@liber.test"))).toBe("/forgot-password/verify");
    expect(supabase.mails).toHaveLength(0);
    expect(await here(() => enterCode("12345678"))).toMatchObject({ code: "INVALID" });
    expect(await here(() => goes(() => resendCode(null, form({}))))).toMatchObject({ ok: true });
  }));

  it("sends one mail a minute, six an hour, and the last code stays good", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    const [here, stranger] = [browser(), browser()];
    await here(() => forgot());
    const { code } = mailTo(EMAIL)!;
    // Somebody else asks for the same address: that doesn't spoil the code that is on its way.
    expect(await stranger(() => forgot())).toBe("/forgot-password/verify");
    expect(supabase.mails).toHaveLength(1);
    expect(await here(() => enterCode(code))).toBe("/reset-password");
    for (let mails = 2; mails <= 5; mails += 1) {
      await later(tx);
      await stranger(() => forgot());
      expect(supabase.mails).toHaveLength(mails);
    }
    expect(await stranger(() => forgot())).toMatchObject({ code: "RATE_LIMITED", message: expect.stringMatching(/^That's a lot of codes\. Ask again in .+, or use the link in the newest email\.$/) });
  }));

  it("cannot be used up by somebody who signs up with the address", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    const [owner, stranger] = [browser(), browser()];
    for (let times = 0; times < 6; times += 1) await stranger(() => goes(() => submitSignUp(null, form({ email: EMAIL, name: "Eve Stranger", password: "not the right one", role: "seller" }))));
    expect(await owner(() => forgot())).toBe("/forgot-password/verify");
    expect(await owner(() => enterCode(mailTo(EMAIL)!.code))).toBe("/reset-password");
  }));

  it.each([["and then signed up", true], ["after signing up", false]])("takes the code of the first mail, too, from whoever asked for a new password %s", (_, passwordFirst) => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD, roles: ["SELLER"] });
    const here = browser();
    const signUp = () => goes(() => submitSignUp(null, form({ email: EMAIL, name: "Another Name", password: "not the right one", role: "buyer" })));
    if (passwordFirst) await here(() => forgot());
    await here(signUp);
    if (!passwordFirst) await here(() => forgot());
    expect(await here(() => enterCode(mailTo(EMAIL)!.code))).toBe("/reset-password");
    // They are no newcomer: a seller's own start, and nothing of the sign-up.
    expect(await here(() => choose(NEW))).toBe("/seller/properties");
    expect(await tx.user.findUniqueOrThrow({ select: { name: true, roles: true }, where: { id } })).toEqual({ name: "Maya Rivera", roles: ["SELLER"] });
  }));

  it("says so when Supabase is away", () => undone(async () => {
    supabase.isDown = true;
    const here = browser();
    expect(await here(() => forgot())).toMatchObject({ code: "UNAVAILABLE" });
    expect(here.cookies.has("liber-code")).toBe(false);
  }));

  it("belongs to the person whose code it was", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, password: PASSWORD });
    const nora = await account(tx, { email: "nora.password@liber.test", name: "Nora Ellison", password: PASSWORD, roles: ["SELLER"] });
    const here = browser();
    await here(() => forgot());
    await here(() => enterCode(mailTo(EMAIL)!.code));
    // Somebody else logs in on the same computer in between.
    await here(() => logIn({ email: "nora.password@liber.test" }));
    expect(here.session()).toBe(nora);
    expect(await here(() => choose(NEW))).toMatchObject({ code: "TOO_LATE" });
  }));

  it("tells about a suspension only whoever has the code", () => undone(async (tx) => {
    await account(tx, { banned: true, email: EMAIL, password: PASSWORD });
    const here = browser();
    await here(() => forgot());
    expect(await here(() => enterCode("00000000"))).toMatchObject({ code: "INVALID" });
    expect(await here(() => enterCode(mailTo(EMAIL)!.code))).toMatchObject({ code: "SUSPENDED", message: expect.stringContaining("Asked buyers for money") });
    expect(here.session()).toBeNull();
  }));

  it("finishes a sign-up that was never confirmed, with nothing of whoever began it", () => undone(async (tx) => {
    const id = await account(tx, { confirmed: false, email: EMAIL, name: "Eve Stranger", password: "a stranger's password", roles: ["SELLER"] });
    const [here, stranger] = [browser(), browser()];
    const strangerLogsIn = () => stranger(() => logIn({ password: "a stranger's password" }));
    await here(() => forgot());
    expect(await here(() => enterCode(mailTo(EMAIL)!.code))).toBe("/reset-password");
    // The code confirms the address. Not even in that moment may the first password open it.
    let answer: unknown;
    supabase.meanwhile.verifyOtp = async () => { answer = await strangerLogsIn(); };
    // Their account page asks for a name and what they want here.
    expect(await here(() => choose(NEW))).toBe("/account");
    expect(answer).toMatchObject({ code: "INVALID" });
    expect(await strangerLogsIn()).toMatchObject({ code: "INVALID" });
    expect(stranger.session()).toBeNull();
    expect(await sessions(tx, id)).toBe(1);
    expect(await tx.user.findUnique({ select: { name: true, roles: true, sellerAccess: true }, where: { id } })).toEqual({ name: "", roles: [], sellerAccess: null });
  }));
});
