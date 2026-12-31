import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", async () => (await import("./supabase.test-helper")).headersMock);
vi.mock("../supabase", async () => (await import("./supabase.test-helper")).supabaseMock);
vi.mock("@supabase/supabase-js", async () => (await import("./supabase.test-helper")).clientMock);
// The answers are held back to look alike, see alike.database.test.ts. Waiting for that proves nothing here.
vi.mock("./limits", async (original) => ({ ...await original<typeof import("./limits")>(), evenly: async () => undefined }));

import type { Tx } from "../core/db";
import { as, form, person, undone } from "../test/database";
import { continueHere, correctEmail, resendCode, submitCode, submitForgot, submitLogIn, submitNewPassword, submitSignUp } from "./actions";
import { GET } from "../../app/signup/verify/state/route";
import { isConfirmedElsewhere } from "./codes";
import { waiting } from "./notes";
import { savePassword } from "./settings";
import { account, browser, freshSupabase, goes, later, mailTo, supabase } from "./supabase.test-helper";

const EMAIL = "maya.signup@liber.test";
const NORA = "nora.signup@liber.test";
const PASSWORD = "seven green doors";
const maya = { email: EMAIL, name: "Maya Rivera", password: PASSWORD, role: "buyer" };

const signUp = (fields: Record<string, string> = {}) => goes(() => submitSignUp(null, form({ ...maya, ...fields })));
const correct = (email: string, from: string) => correctEmail(null, form({ email, from }));
const enterCode = (code: string) => goes(() => submitCode(null, form({ code })));
const forgot = (email = EMAIL) => goes(() => submitForgot(null, form({ email })));
const logIn = (password: string, email = EMAIL) => goes(() => submitLogIn(null, form({ email, password })));
const goOn = () => goes(() => continueHere(null, form({})));
const sendAgain = () => resendCode(null, form({}));
const who = async (tx: Tx, email = EMAIL) => tx.user.findUnique({ select: { id: true, name: true, roles: true, sellerAccess: { select: { status: true } } }, where: { email } });

beforeEach(freshSupabase);

describe("signing up", () => {
  it.each([["buyer", ["BUYER"], "/buyer/profile", null], ["seller", ["SELLER"], "/seller/properties/new", "PENDING"], ["both", ["BUYER", "SELLER"], "/buyer/profile", "PENDING"]])(
    "as %s: a code by mail, then in", (role, roles, start, access) => undone(async (tx) => {
      const here = browser();
      expect(await here(() => signUp({ email: " Maya.Signup@Liber.test ", name: "  Maya   Rivera ", role }))).toBe("/signup/verify");
      expect(here.session()).toBeNull();
      expect(await who(tx)).toEqual({ id: expect.any(String), name: "Maya Rivera", roles, sellerAccess: null });

      expect(await here(() => enterCode(`Your code is ${mailTo(EMAIL)!.code}.`))).toBe(start);
      const me = await who(tx);
      expect(here.session()).toBe(me!.id);
      // Waits for an admin from the moment the address is proven, not before.
      expect(me!.sellerAccess?.status ?? null).toBe(access);
      expect(here.cookies.has("liber-code")).toBe(false);
    }),
  );

  it("goes on to where they were going, but only on our own site", () => undone(async () => {
    const here = browser();
    await here(() => signUp({ next: "/buyers/abc?from=map" }));
    expect(await here(() => enterCode(mailTo(EMAIL)!.code))).toBe("/buyers/abc?from=map");
    const other = browser();
    await other(() => signUp({ email: NORA, next: "//evil.example/login" }));
    expect(await other(() => enterCode(mailTo(NORA)!.code))).toBe("/buyer/profile");
  }));

  it("leads back to the map whoever wants to sell, and begins a buyer's profile with the search", () => undone(async () => {
    supabase.confirmsAtOnce = true;
    for (const [role, page] of [["buyer", "/buyer/profile?from=beds%3D3"], ["seller", "/?beds=3"], ["both", "/?beds=3"]]) {
      expect(await browser()(() => signUp({ email: `${role}.signup@liber.test`, next: "/?beds=3", role: role! }))).toBe(page);
    }
  }));

  it("is over at once when Supabase asks for no confirmation", () => undone(async (tx) => {
    supabase.confirmsAtOnce = true;
    const here = browser();
    expect(await here(() => signUp({ role: "seller" }))).toBe("/seller/properties/new");
    expect(here.session()).toBe((await who(tx))!.id);
  }));

  it("says what is wrong next to each field, and nothing happens", () => undone(async (tx) => {
    const here = browser();
    expect(await here(() => signUp({ email: "maya@liber", name: " ", password: "short", role: "admin" }))).toEqual({
      code: "INVALID", message: "Check the marked fields.", ok: false,
      errors: {
        email: "That doesn't look like an email address.", name: "Enter your name.", password: "Use at least 12 characters.",
        role: "Choose one, so we know where to start.",
      },
    });
    expect(await here(() => signUp({ password: "password password" }))).toMatchObject({ errors: { password: "This password has leaked somewhere before. Choose another one." }, ok: false });
    expect(await who(tx)).toBeNull();
    expect(await here(waiting)).toBeNull();
  }));

  it("asks once for a last name, and takes a person at their word who has none", () => undone(async (tx) => {
    const here = browser();
    expect(await here(() => signUp({ email: "maya@liber", name: "Maya" }))).toMatchObject({
      errors: { email: "That doesn't look like an email address.", name: "Add your last name, if you have one." }, ok: false,
    });
    expect(await who(tx)).toBeNull();
    expect(await here(() => signUp({ askedName: "yes", name: "Maya" }))).toBe("/signup/verify");
    expect(await who(tx)).toMatchObject({ name: "Maya" });
  }));

  it("costs nobody a mail while they look for a password that has not leaked", () => undone(async () => {
    const here = browser();
    for (let times = 0; times < 9; times += 1) expect(await here(() => signUp({ password: "password password" }))).toMatchObject({ errors: { password: expect.stringContaining("leaked") } });
    expect(await here(() => signUp())).toBe("/signup/verify");
    expect(supabase.mails).toHaveLength(1);
  }));

  it("keeps two people in two tabs of one browser apart", () => undone(async (tx) => {
    const here = browser();
    await here(() => signUp({ role: "seller" }));
    const { code } = mailTo(EMAIL)!;
    await here(() => signUp({ email: NORA, name: "Tom Stone" }));
    // The first tab still shows her address, and sends it once more.
    expect(await here(() => correct(EMAIL, EMAIL))).toMatchObject({ code: "NOT_WAITING" });
    expect(await who(tx)).toMatchObject({ name: "Maya Rivera", roles: ["SELLER"] });
    expect(await here(() => logIn(PASSWORD))).toBe("/signup/verify");
    expect(await here(() => enterCode(code))).toBe("/seller/properties/new");
    expect(await who(tx)).toMatchObject({ name: "Maya Rivera", roles: ["SELLER"] });
  }));

  it("never blames the person when Supabase is away, and counts nothing", () => undone(async (tx) => {
    supabase.isDown = true;
    const here = browser();
    for (let press = 0; press < 7; press += 1) expect(await here(() => signUp())).toMatchObject({ code: "UNAVAILABLE", errors: undefined, ok: false });
    expect(here.cookies.size).toBe(0);
    supabase.isDown = false;
    expect(await here(() => signUp())).toBe("/signup/verify");
    await later(tx);
    supabase.isDown = true;
    for (let press = 0; press < 7; press += 1) expect(await here(sendAgain)).toMatchObject({ code: "UNAVAILABLE" });
    supabase.isDown = false;
    expect(await here(sendAgain)).toMatchObject({ ok: true });
    expect(supabase.mails).toHaveLength(2);
  }));

  it("takes two presses at the same moment for one", () => undone(async (tx) => {
    const here = browser();
    let other: unknown;
    supabase.meanwhile.signUp = async () => { other = await here(() => signUp()); };
    expect([await here(() => signUp()), other]).toEqual(["/signup/verify", "/signup/verify"]);
    expect(await tx.user.count({ where: { email: EMAIL } })).toBe(1);
    expect(await here(() => enterCode(mailTo(EMAIL)!.code))).toBe("/buyer/profile");
  }));

  it("stops an address that belongs to an older account under another identity", () => undone(async (tx) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubEnv("LIBER_SUPPORT_EMAIL", "help@liber.test");
    await tx.user.update({ data: { email: EMAIL }, where: { id: await person(tx, ["BUYER"]) } });
    expect(await browser()(() => signUp())).toMatchObject({
      code: "NEEDS_CHECK", message: "We have to check something before this address can be used. Write to help@liber.test.",
    });
    vi.unstubAllEnvs();
  }));
});

describe("an address that has an account", () => {
  it("looks like any other, changes nothing, and only its mailbox hears about it, once a day", () => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD });
    const [stranger, newcomer] = [browser(), browser()];
    expect(await stranger(() => signUp({ name: "Eve Stranger", password: "not the right one", role: "seller" }))).toBe("/signup/verify");
    expect(await newcomer(() => signUp({ email: NORA }))).toBe("/signup/verify");
    // What the stranger's browser holds has the same shape as after a real sign-up.
    const [a, b] = [await stranger(waiting), await newcomer(waiting)];
    expect(Object.keys(a!).sort()).toEqual(Object.keys(b!).sort());
    expect(a!.mark).toHaveLength(b!.mark.length);

    expect(await who(tx)).toEqual({ id, name: "Maya Rivera", roles: ["BUYER"], sellerAccess: null });
    expect(mailTo(EMAIL)).toBeUndefined();
    await stranger(() => signUp({ password: "still not the right one" }));
    expect(await tx.emailOutbox.findMany({ select: { kind: true }, where: { userId: id } })).toEqual([{ kind: "SIGNUP_AGAIN" }]);

    // The rest of the page changes nothing either.
    await later(tx);
    expect(await stranger(sendAgain)).toMatchObject({ ok: true });
    expect(await stranger(() => enterCode("12345678"))).toMatchObject({ code: "INVALID", errors: { code: expect.stringContaining("Wrong or old code") } });
    expect(mailTo(EMAIL)).toBeUndefined();
    expect(await stranger(isConfirmedElsewhere)).toBe(false);
    expect(await stranger(goOn)).toMatchObject({ ok: true });
    expect(stranger.session()).toBeNull();
  }));

  it("lets its owner in with the right password", () => undone(async (tx) => {
    const id = await account(tx, { email: EMAIL, password: PASSWORD });
    const here = browser();
    expect(await here(() => signUp({ name: "Another Name", role: "seller" }))).toBe("/buyer/profile");
    expect(here.session()).toBe(id);
    expect(await who(tx)).toMatchObject({ name: "Maya Rivera", roles: ["BUYER"] });
  }));

  it("gets the name and role that a broken-off sign-up left out", () => undone(async (tx) => {
    await account(tx, { email: EMAIL, name: "", password: PASSWORD, roles: [] });
    expect(await browser()(() => signUp({ role: "seller" }))).toBe("/seller/properties/new".replace("/new", ""));
    expect(await who(tx)).toMatchObject({ name: "Maya Rivera", roles: ["SELLER"], sellerAccess: { status: "PENDING" } });
  }));
});

describe("a sign-up nobody has confirmed", () => {
  it("starts over with the newest password, name and code", () => undone(async (tx) => {
    const [first, second] = [browser(), browser()];
    await first(() => signUp({ name: "Maya Old", password: "the first password" }));
    const oldCode = mailTo(EMAIL)!.code;
    expect(await second(() => signUp({ role: "seller" }))).toBe("/signup/verify");
    expect(await who(tx)).toMatchObject({ name: "Maya Rivera", roles: ["SELLER"] });
    expect(await second(() => enterCode(oldCode))).toMatchObject({ code: "INVALID" });
    expect(await second(() => enterCode(mailTo(EMAIL)!.code))).toBe("/seller/properties/new");
    expect(await browser()(() => logIn("the first password"))).toMatchObject({ code: "INVALID" });
    expect(await browser()(() => logIn(PASSWORD))).toBe("/seller/properties");
  }));

  it("never leaves the owner of the mailbox in an account with a stranger's password", () => undone(async (tx) => {
    const [owner, stranger] = [browser(), browser()];
    await owner(() => signUp());
    // Somebody else signs up with the same address; the newest code still goes to its mailbox.
    await stranger(() => signUp({ name: "Eve Stranger", password: "a stranger's password", role: "seller" }));
    // The code confirms the address, and in this very moment the stranger tries to come in: by the open page, and by the password.
    const tried: unknown[] = [];
    const strangerTries = async () => { for (const way of [isConfirmedElsewhere, goOn, () => logIn("a stranger's password")]) tried.push(await stranger(way)); };
    supabase.meanwhile.verifyOtp = strangerTries;
    expect(await owner(() => enterCode(mailTo(EMAIL)!.code))).toBe("/reset-password");
    await strangerTries();
    expect(tried).toMatchObject([false, { ok: true }, { code: "INVALID" }, false, { ok: true }, { code: "INVALID" }]);
    expect(stranger.session()).toBeNull();
    expect(await who(tx)).toMatchObject({ name: "Maya Rivera", roles: ["BUYER"] });
    expect(await owner(() => goes(() => submitNewPassword(null, form({ password: "nine blue windows" }))))).toBe("/buyer/profile");
    expect(await tx.$queryRaw`SELECT count(*)::int AS sessions FROM auth.sessions WHERE user_id = ${(await who(tx))!.id}::uuid`).toEqual([{ sessions: 1 }]);
  }));

  it("never puts a stranger's password on an account that its owner confirms in the same moment", () => undone(async (tx) => {
    const [owner, stranger] = [browser(), browser()];
    await owner(() => signUp());
    let page: unknown;
    supabase.meanwhile.updateUserById = async () => { page = await owner(() => enterCode(mailTo(EMAIL)!.code)); };
    expect(await stranger(() => signUp({ name: "Eve Stranger", password: "a stranger's password", role: "seller" }))).toBe("/signup/verify");
    expect(page).toBe("/buyer/profile");
    const me = (await who(tx))!;
    expect(me).toMatchObject({ name: "Maya Rivera", roles: ["BUYER"] });
    expect(await stranger(() => logIn("a stranger's password"))).toMatchObject({ code: "INVALID" });
    expect(await stranger(goOn)).toMatchObject({ ok: true });
    expect(stranger.session()).toBeNull();
    // Nobody is inside, and the owner reads in a mail that they have an account and how to choose a new password.
    expect(await tx.$queryRaw`SELECT count(*)::int AS sessions FROM auth.sessions WHERE user_id = ${me.id}::uuid`).toEqual([{ sessions: 0 }]);
    expect(await tx.emailOutbox.findMany({ select: { kind: true }, where: { userId: me.id } })).toEqual([{ kind: "SIGNUP_AGAIN" }]);
    await owner(() => forgot());
    expect(await owner(() => enterCode(mailTo(EMAIL)!.code))).toBe("/reset-password");
  }));
});

// The note in a browser says that the account has the password typed there. It must never say so about somebody else's.
describe("two people who sign up with one address in the same second", () => {
  const EVES = "a stranger's password";
  const eve = { name: "Eve Stranger", password: EVES, role: "seller" };
  /** Eve has signed up with Maya's address before. */
  const begin = async (tx: Tx) => {
    const [owner, stranger] = [browser(), browser({ far: true })];
    await stranger(() => signUp(eve));
    await later(tx);
    return { owner, stranger };
  };
  const isOutside = async (stranger: ReturnType<typeof browser>) => {
    expect(await stranger(isConfirmedElsewhere)).toBe(false);
    expect(await stranger(goOn)).toMatchObject({ ok: true });
    expect(await stranger(() => logIn(EVES))).toMatchObject({ code: "INVALID" });
    expect(stranger.session()).toBeNull();
  };

  it("the owner chooses a password when a stranger's came last", () => undone(async (tx) => {
    const { owner, stranger } = await begin(tx);
    supabase.meanwhile.resend = async () => { await stranger(() => signUp(eve)); };
    await owner(() => signUp());
    expect(await owner(() => enterCode(mailTo(EMAIL)!.code))).toBe("/reset-password");
    await isOutside(stranger);
    expect(await owner(() => goes(() => submitNewPassword(null, form({ password: PASSWORD }))))).toBe("/buyer/profile");
    expect(await who(tx)).toMatchObject({ name: "Maya Rivera", roles: ["BUYER"] });
  }));

  it("the stranger's page stays outside when the owner's came last", () => undone(async (tx) => {
    const { owner, stranger } = await begin(tx);
    supabase.meanwhile.resend = async () => { await owner(() => signUp()); };
    await stranger(() => signUp(eve));
    await owner(() => enterCode(mailTo(EMAIL)!.code));
    await isOutside(stranger);
  }));

  it("so does a stranger who logs in with an older sign-up at that moment", () => undone(async (tx) => {
    const { owner, stranger } = await begin(tx);
    supabase.meanwhile.notConfirmed = async () => { await owner(() => signUp()); };
    expect(await stranger(() => logIn(EVES))).toBe("/signup/verify");
    await owner(() => enterCode(mailTo(EMAIL)!.code));
    await isOutside(stranger);
  }));

  it("or while the owner confirms and the account has no password yet", () => undone(async (tx) => {
    const [owner, stranger] = [browser(), browser({ far: true })];
    await owner(() => signUp());
    await later(tx);
    await stranger(() => signUp(eve));
    let page: unknown;
    supabase.meanwhile.notConfirmed = async () => { page = await owner(() => enterCode(mailTo(EMAIL)!.code)); };
    await stranger(() => logIn(EVES));
    expect(page).toBe("/reset-password");
    await isOutside(stranger);
  }));
});

describe("a code page that is still open when the link was used elsewhere", () => {
  /** What the open page hears when it asks. */
  const state = async () => (await (await GET()).json() as { state: string }).state;
  const confirmed = async (tx: Tx) => {
    const laptop = browser();
    await laptop(() => signUp());
    expect(await laptop(state)).toBe("waiting");
    await tx.$executeRaw`UPDATE auth.users SET email_confirmed_at = now() WHERE email = ${EMAIL}`;
    expect(await laptop(state)).toBe("confirmed");
    return laptop;
  };

  it("goes on by itself", () => undone(async (tx) => {
    const laptop = await confirmed(tx);
    expect(await browser()(state)).toBe("gone");
    expect(await laptop(goOn)).toBe("/buyer/profile");
    expect(laptop.session()).toBe((await who(tx))!.id);
  }));

  it("does so for an hour, and asking for another code does not make it longer", () => undone(async (tx) => {
    const laptop = await confirmed(tx);
    await later(tx, 61 * 60);
    expect(await laptop(state)).toBe("waiting");
    expect(await laptop(sendAgain)).toMatchObject({ ok: true });
    expect(await laptop(state)).toBe("waiting");
    expect(await laptop(goOn)).toEqual({ message: undefined, ok: true });
    expect(laptop.session()).toBeNull();
  }));

  it.each(["generateLink", "linkIsMade"] as const)("stays outside when the owner changes the password in the same moment (%s)", (moment) => undone(async (tx) => {
    const [laptop, phone] = [await confirmed(tx), browser()];
    const { id } = (await who(tx))!;
    await phone(() => logIn(PASSWORD));
    let saved: unknown;
    supabase.meanwhile[moment] = async () => { saved = await phone(() => as(id, () => savePassword(null, form({ current: PASSWORD, password: "nine blue windows" })))); };
    expect(await laptop(goOn)).toEqual({ message: undefined, ok: true });
    expect(saved).toMatchObject({ message: "Password changed. Other devices are logged out." });
    expect([laptop.session(), phone.session()]).toEqual([null, id]);
    expect(await tx.$queryRaw`SELECT count(*)::int AS sessions FROM auth.sessions WHERE user_id = ${id}::uuid`).toEqual([{ sessions: 1 }]);
  }));
});

describe("the code page", () => {
  it("stops guessing after ten tries in an hour, from wherever they come", () => undone(async (tx) => {
    await browser()(() => signUp());
    const { code } = mailTo(EMAIL)!;
    const nora = browser();
    await nora(() => signUp({ email: NORA }));
    // Somebody else's code is worth nothing here.
    expect(await nora(() => enterCode(code))).toMatchObject({ code: "INVALID" });
    for (let attempt = 0; attempt < 9; attempt += 1) await nora(() => enterCode("00000000"));
    expect(await nora(() => enterCode(mailTo(NORA)!.code))).toMatchObject({ code: "RATE_LIMITED", message: expect.stringMatching(/^Too many codes\. Wait .+, or use the link/) });
    await later(tx, 59 * 60);
    expect(await nora(() => enterCode(mailTo(NORA)!.code))).toMatchObject({ code: "RATE_LIMITED" });
    // An hour is over, and there is a new mail.
    await later(tx, 2 * 60);
    await nora(sendAgain);
    expect(await nora(() => enterCode(mailTo(NORA)!.code))).toBe("/buyer/profile");
  }));

  it("takes a code once, also from somebody who waits for the same address with another password", () => undone(async () => {
    const [here, stranger] = [browser(), browser()];
    await stranger(() => signUp({ name: "Eve Stranger", password: "a stranger's password" }));
    await here(() => signUp());
    const { code } = mailTo(EMAIL)!;
    expect(await here(() => enterCode(code))).toBe("/buyer/profile");
    expect(await stranger(() => enterCode(code))).toMatchObject({ code: "INVALID" });
    expect(stranger.session()).toBeNull();
  }));

  it("sends another mail once a minute, for six presses an hour", () => undone(async (tx) => {
    const here = browser();
    await here(() => signUp());
    const { code } = mailTo(EMAIL)!;
    // The one from a moment ago is still on its way.
    expect(await here(sendAgain)).toMatchObject({ message: "Sent. Only the code from the newest email works.", ok: true });
    expect(supabase.mails).toHaveLength(1);
    for (let mails = 2; mails <= 5; mails += 1) {
      await later(tx);
      expect(await here(sendAgain)).toMatchObject({ ok: true });
      expect(supabase.mails).toHaveLength(mails);
    }
    expect(await here(() => enterCode(code))).toMatchObject({ code: "INVALID" });
    await later(tx);
    expect(await here(sendAgain)).toMatchObject({ code: "RATE_LIMITED" });
    expect(await here(() => enterCode(mailTo(EMAIL)!.code))).toBe("/buyer/profile");
  }));

  it("corrects the address and keeps the password", () => undone(async (tx) => {
    const here = browser();
    await here(() => signUp({ email: "maya@gmial.test" }));
    const wrongCode = mailTo("maya@gmial.test")!.code;
    expect(await here(() => correct("maya@gmial.test", "maya@gmial.test"))).toMatchObject({ errors: { email: "That's the address we already use." } });
    expect(await here(() => correct(EMAIL, "maya@gmial.test"))).toEqual({ message: `Sent to ${EMAIL}.`, ok: true });
    expect(await here(() => enterCode(wrongCode))).toMatchObject({ code: "INVALID" });
    expect(await here(() => enterCode(mailTo(EMAIL)!.code))).toBe("/buyer/profile");
    expect(await tx.user.count({ where: { email: { contains: "gmial" } } })).toBe(0);
    expect(await browser()(() => logIn(PASSWORD))).toBe("/buyer/profile");
  }));

  it("never says that the corrected address has an account, and never takes it over", () => undone(async (tx) => {
    const id = await account(tx, { email: NORA, name: "Nora Ellison", password: "nora's own password", roles: ["SELLER"] });
    const here = browser();
    await here(() => signUp());
    expect(await here(() => correct(NORA, EMAIL))).toEqual({ message: `Sent to ${NORA}.`, ok: true });
    expect(mailTo(NORA)).toBeUndefined();
    expect(await who(tx, NORA)).toMatchObject({ id, name: "Nora Ellison", roles: ["SELLER"] });
    expect(await tx.emailOutbox.count({ where: { kind: "SIGNUP_AGAIN", userId: id } })).toBe(1);
    // Corrected once more, now to a free address: they choose a password after the code, because ours is not known there.
    // Pressed twice at the same moment, it is still one account.
    supabase.meanwhile.signUp = async () => { await here(() => correct("maya.new@liber.test", NORA)); };
    expect(await here(() => correct("maya.new@liber.test", NORA))).toMatchObject({ ok: true });
    expect(await here(() => enterCode(mailTo("maya.new@liber.test")!.code))).toBe("/reset-password");
    expect(await here(() => goes(() => submitNewPassword(null, form({ password: PASSWORD }))))).toBe("/buyer/profile");
    expect(await who(tx, "maya.new@liber.test")).toMatchObject({ name: "Maya Rivera", roles: ["BUYER"] });
  }));

  it("changes nothing about somebody else's sign-up before the code has come", () => undone(async (tx) => {
    const [nora, here] = [browser(), browser()];
    await nora(() => signUp({ email: NORA, name: "Nora Ellison", password: "nora's own password", role: "seller" }));
    await here(() => signUp());
    await later(tx);
    expect(await here(() => correct(NORA, EMAIL))).toMatchObject({ ok: true });
    expect(await who(tx, NORA)).toMatchObject({ name: "Nora Ellison", roles: ["SELLER"] });
    expect(await nora(() => enterCode(mailTo(NORA)!.code))).toBe("/seller/properties/new");
    expect(await here(goOn)).toMatchObject({ ok: true });
    expect(here.session()).toBeNull();
  }));

  it("has nothing to say to a browser that did not sign up", () => undone(async () => {
    const other = browser();
    other.cookies.set("liber-code", "e30.forged");
    expect(await other(() => enterCode("12345678"))).toMatchObject({ code: "NOT_WAITING" });
    expect(await other(sendAgain)).toMatchObject({ code: "NOT_WAITING" });
    expect(await other(() => correct(EMAIL, "maya@gmial.test"))).toMatchObject({ code: "NOT_WAITING" });
    expect(await other(isConfirmedElsewhere)).toBe(false);
  }));
});
