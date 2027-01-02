import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", async () => (await import("./supabase.test-helper")).headersMock);
vi.mock("../supabase", async () => (await import("./supabase.test-helper")).supabaseMock);
vi.mock("@supabase/supabase-js", async () => (await import("./supabase.test-helper")).clientMock);
vi.mock("./limits", async (original) => ({ ...await original<typeof import("./limits")>(), evenly: async () => undefined }));

import { TERMS_VERSION } from "../../lib/terms";
import type { Tx } from "../core/db";
import { as, form, undone } from "../test/database";
import { submitAddressLink, submitLogIn } from "./actions";
import { newAddressOf } from "./addresses";
import { isNameChecked, isOpenElsewhere } from "./me";
import { acceptTerms, chooseRole, confirmEmailChange, logOutOthers, resendEmailCodes, saveColor, saveName, savePassword, startEmailChange } from "./settings";
import { account, browser, freshSupabase, goes, later, mailTo, supabase } from "./supabase.test-helper";
import { linkBehind, sealLink } from "./tokens";

const EMAIL = "maya.settings@liber.test";
const NEW_EMAIL = "maya.rivera.settings@liber.test";
const PASSWORD = "seven green doors";

/** Somebody at their own computer. */
async function signedIn(tx: Tx, more: Partial<Parameters<typeof account>[1]> = {}) {
  const id = await account(tx, { email: EMAIL, password: PASSWORD, ...more });
  const here = browser();
  await here(() => goes(() => submitLogIn(null, form({ email: more.email ?? EMAIL, password: PASSWORD }))));
  return { act: (action: (previous: null, form: FormData) => Promise<unknown>, fields = {}) => here(() => as(id, () => goes(() => action(null, form(fields))))), here, id };
}
const me = (tx: Tx, id: string) => tx.user.findUnique({ select: { avatarVariant: true, email: true, name: true, roles: true }, where: { id } });
const olderBy = (tx: Tx, id: string, seconds: number) => tx.$executeRaw`UPDATE auth.users SET email_change_sent_at = now() - make_interval(secs => ${seconds}) WHERE id = ${id}::uuid`;

beforeEach(freshSupabase);

it("whoever signed up under older terms is asked about the new ones, once", () => undone(async (tx) => {
  const { act, here, id } = await signedIn(tx);
  const ask = async () => (await here(async () => (await vi.importActual<typeof import("../session")>("../session")).getSessionUser()))?.hasOldTerms;
  await tx.user.update({ data: { termsVersion: "2026-01-01" }, where: { id } });
  expect(await ask()).toBe(true);
  expect(await act(acceptTerms)).toMatchObject({ ok: true });
  expect(await ask()).toBeUndefined();
  expect(await tx.user.findUniqueOrThrow({ select: { termsAcceptedAt: true, termsVersion: true }, where: { id } })).toEqual({ termsAcceptedAt: expect.any(Date), termsVersion: TERMS_VERSION });
}));

describe("name and color", () => {
  it("are theirs to change until papers with the name are checked", () => undone(async (tx) => {
    const { act, id } = await signedIn(tx);
    expect(await act(saveName, { name: " Maya  Rivera-Cruz " })).toMatchObject({ message: "Saved" });
    expect(await act(saveName, { name: "Maya 2" })).toMatchObject({ errors: { name: "A name can only have letters, hyphens, apostrophes and periods." } });
    expect(await act(saveColor, { color: 3 })).toMatchObject({ message: "Saved" });
    expect(await act(saveColor, { color: 8 })).toMatchObject({ ok: false });
    expect(await me(tx, id)).toMatchObject({ avatarVariant: expect.stringMatching(/^avatarka:animals:\d+$/), name: "Maya Rivera-Cruz" });

    const profile = await tx.buyerProfile.create({ data: { userId: id }, select: { id: true } });
    const paper = await tx.verificationDocument.create({ data: { buyerProfileId: profile.id, documentType: "IDENTITY", storagePath: `${id}/id.pdf`, userId: id }, select: { id: true } });
    expect(await isNameChecked(id)).toBe(true);
    expect(await act(saveName, { name: "Somebody Else" })).toMatchObject({ code: "CONFLICT" });
    await tx.verificationDocument.update({ data: { rejectionReason: "Not readable", reviewStatus: "REJECTED", reviewedAt: new Date() }, where: { id: paper.id } });
    // One word is a whole name for many people.
    expect(await act(saveName, { name: "李明" })).toMatchObject({ ok: true });

    const now = new Date();
    await tx.identityCheck.create({ data: { amountCents: 1_900, expiresAt: now, nameOnId: "MAYA RIVERA", paidAt: now, status: "VERIFIED", userId: id, verifiedAt: now } });
    expect(await act(saveName, { name: "Somebody Else" })).toMatchObject({ code: "CONFLICT" });
  }));
});

describe("an account whose sign-up broke off", () => {
  it("answers once what it is for", () => undone(async (tx) => {
    const { act, id } = await signedIn(tx, { name: "", roles: [] });
    expect(await act(chooseRole, { name: "Maya Rivera", role: "admin" })).toMatchObject({ code: "INVALID" });
    expect(await act(chooseRole, { name: "Maya Rivera", role: "seller" })).toEqual({ next: "/seller/properties", ok: true });
    expect(await me(tx, id)).toMatchObject({ name: "Maya Rivera", roles: ["SELLER"] });
    expect(await tx.sellerAccess.findUnique({ select: { status: true }, where: { userId: id } })).toEqual({ status: "PENDING" });
    expect(await act(chooseRole, { name: "Maya Rivera", role: "both" })).toEqual({ next: "/seller/properties", ok: true });
    expect(await me(tx, id)).toMatchObject({ roles: ["SELLER"] });
  }));
});

describe("the password", () => {
  it("changes with the old one, and other devices are out", () => undone(async (tx) => {
    const { act, here, id } = await signedIn(tx);
    const phone = browser();
    await phone(() => goes(() => submitLogIn(null, form({ email: EMAIL, password: PASSWORD }))));
    expect(await here(() => isOpenElsewhere(id))).toBe(true);
    expect(await act(savePassword, { current: "a wrong one", password: "nine blue windows" })).toMatchObject({ errors: { current: "That's not your password." } });
    expect(await act(savePassword, { current: PASSWORD, password: PASSWORD })).toMatchObject({ errors: { password: "That's the password you have now." } });
    expect(await act(savePassword, { current: PASSWORD, password: "nine blue windows" })).toMatchObject({ message: "Password changed. Other devices are logged out." });
    // Checking the old password left nothing behind that would count as another device.
    expect(await here(() => isOpenElsewhere(id))).toBe(false);
    expect(await phone(() => goes(() => submitLogIn(null, form({ email: EMAIL, password: PASSWORD }))))).toMatchObject({ ok: false });
  }));

  it("changes also where Supabase wants a new login first, and this device stays in", () => undone(async (tx) => {
    supabase.wantsNewLogin = true;
    const { act, here, id } = await signedIn(tx);
    await tx.$executeRaw`UPDATE auth.sessions SET created_at = now() - interval '2 days' WHERE user_id = ${id}::uuid`;
    expect(await act(savePassword, { current: PASSWORD, password: "password password" })).toMatchObject({ errors: { password: expect.stringContaining("leaked") } });
    expect(await act(savePassword, { current: PASSWORD, password: "nine blue windows" })).toMatchObject({ message: "Password changed. Other devices are logged out." });
    expect(here.session()).toBe(id);
    expect(await here(() => isOpenElsewhere(id))).toBe(false);
    expect(await browser()(() => goes(() => submitLogIn(null, form({ email: EMAIL, password: "nine blue windows" }))))).toBe("/buyer/profile");
  }));

  it("can't be guessed at an open computer", () => undone(async (tx) => {
    const { act } = await signedIn(tx);
    await tx.$executeRaw`DELETE FROM app_private.rate_limit_buckets`;
    for (let attempt = 0; attempt < 5; attempt += 1) await act(savePassword, { current: `guess ${attempt}`, password: "nine blue windows" });
    expect(await act(savePassword, { current: PASSWORD, password: "nine blue windows" })).toMatchObject({ code: "RATE_LIMITED" });
    // Nor by asking for a new address instead.
    expect(await act(startEmailChange, { current: PASSWORD, email: NEW_EMAIL })).toMatchObject({ code: "RATE_LIMITED" });
  }));
});

it("logs out the other devices and stays here", () => undone(async (tx) => {
  const { act, here, id } = await signedIn(tx);
  await browser()(() => goes(() => submitLogIn(null, form({ email: EMAIL, password: PASSWORD }))));
  expect(await act(logOutOthers)).toMatchObject({ message: "Logged out everywhere else." });
  expect(await here(() => isOpenElsewhere(id))).toBe(false);
  expect(here.session()).toBe(id);
}));

describe("a new email address", () => {
  it("needs the password and a code from each mailbox", () => undone(async (tx) => {
    const { act, here, id } = await signedIn(tx);
    expect(await act(startEmailChange, { current: "a wrong one", email: NEW_EMAIL })).toMatchObject({ errors: { current: "That's not your password." } });
    expect(await act(startEmailChange, { current: PASSWORD, email: EMAIL.toUpperCase() })).toMatchObject({ errors: { email: "That's your address already." } });
    expect(await act(startEmailChange, { current: PASSWORD, email: NEW_EMAIL })).toEqual({ ok: true });
    expect(await newAddressOf(id)).toMatchObject({ email: NEW_EMAIL, open: ["old", "new"] });
    expect(await me(tx, id)).toMatchObject({ email: EMAIL });

    const [old, fresh] = [mailTo(EMAIL)!.code, mailTo(NEW_EMAIL)!.code];
    expect(await act(confirmEmailChange, { to: NEW_EMAIL })).toMatchObject({ errors: { new: "Enter the code.", old: "Enter the code." } });
    // The codes belong to their mailbox: mixed up they are worth nothing.
    expect(await act(confirmEmailChange, { new: old, to: NEW_EMAIL })).toMatchObject({ errors: { new: expect.stringContaining("Wrong or old code") } });
    // A right one counts, whatever is wrong with the other.
    expect(await act(confirmEmailChange, { new: "00000000", old, to: NEW_EMAIL })).toMatchObject({ errors: { new: expect.stringContaining("Wrong or old code") } });
    expect(await newAddressOf(id)).toMatchObject({ open: ["new"] });
    expect(await act(confirmEmailChange, { new: fresh, to: NEW_EMAIL })).toEqual({ message: `Your email is now ${NEW_EMAIL}.`, ok: true });
    expect(await newAddressOf(id)).toBeNull();
    expect(await me(tx, id)).toMatchObject({ email: NEW_EMAIL });
    expect(here.session()).toBe(id);
    expect(await here(() => isOpenElsewhere(id))).toBe(false);
  }));

  it("takes both codes at once, and the links from the mails", () => undone(async (tx) => {
    const { act, here, id } = await signedIn(tx);
    await act(startEmailChange, { current: PASSWORD, email: NEW_EMAIL });
    expect(await act(confirmEmailChange, { new: mailTo(NEW_EMAIL)!.code, old: mailTo(EMAIL)!.code, to: NEW_EMAIL })).toMatchObject({ message: `Your email is now ${NEW_EMAIL}.` });

    await later(tx);
    await act(startEmailChange, { current: PASSWORD, email: EMAIL });
    const phone = browser();
    const page = async (email: string) => sealLink((await linkBehind(mailTo(email)!.token, "email_change"))!);
    const confirm = (link: string) => goes(() => submitAddressLink(null, form({ link })));
    const [fresh, old] = [await page(EMAIL), await page(NEW_EMAIL)];
    expect(await phone(() => confirm(fresh))).toBe("/auth/confirm?left=1");
    expect(phone.session()).toBeNull();
    expect(await here(() => confirm(old))).toBe("/account");
    expect(await me(tx, id)).toMatchObject({ email: EMAIL });
    expect(await phone(() => confirm(mailTo(NEW_EMAIL)!.token))).toMatchObject({ code: "OLD_LINK" });
  }));

  it("is named right when the form comes again and they are already on their way to another one", () => undone(async (tx) => {
    const { act, id } = await signedIn(tx);
    await act(startEmailChange, { current: PASSWORD, email: NEW_EMAIL });
    const codes = { new: mailTo(NEW_EMAIL)!.code, old: mailTo(EMAIL)!.code, to: NEW_EMAIL };
    await act(confirmEmailChange, codes);
    await later(tx);
    expect(await act(startEmailChange, { current: PASSWORD, email: "third.settings@liber.test" })).toEqual({ ok: true });
    expect(await act(confirmEmailChange, codes)).toEqual({ message: `Your email is now ${NEW_EMAIL}.`, ok: true });
    expect(await newAddressOf(id)).toMatchObject({ email: "third.settings@liber.test", open: ["old", "new"] });
  }));

  it("stays where it is when the links are too old", () => undone(async (tx) => {
    const { act, here, id } = await signedIn(tx);
    await act(startEmailChange, { current: PASSWORD, email: NEW_EMAIL });
    const link = sealLink((await linkBehind(mailTo(NEW_EMAIL)!.token, "email_change"))!);
    // Another code went out in the meantime.
    await olderBy(tx, id, 61);
    await act(resendEmailCodes);
    expect(await here(() => goes(() => submitAddressLink(null, form({ link }))))).toMatchObject({ code: "OLD_LINK" });
    expect(await me(tx, id)).toMatchObject({ email: EMAIL });
    expect(await newAddressOf(id)).toMatchObject({ open: ["old", "new"] });
  }));

  it("is refused when somebody has it, a few times a day at most", () => undone(async (tx) => {
    await account(tx, { email: "nora.settings@liber.test", name: "Nora Ellison", password: "another password" });
    const { act, id } = await signedIn(tx);
    const ask = async () => {
      await tx.$executeRaw`DELETE FROM app_private.rate_limit_buckets WHERE namespace LIKE 'login%'`;
      return act(startEmailChange, { current: PASSWORD, email: "nora.settings@liber.test" });
    };
    for (let attempt = 0; attempt < 5; attempt += 1) expect(await ask()).toMatchObject({ errors: { email: "This address can't be used. It may have its own LiberDoor account." } });
    expect(await ask()).toMatchObject({ code: "RATE_LIMITED" });
    expect(await newAddressOf(id)).toBeNull();
  }));

  it("waits a minute between mails, and an hour for the codes", () => undone(async (tx) => {
    const { act, id } = await signedIn(tx);
    await act(startEmailChange, { current: PASSWORD, email: NEW_EMAIL });
    const { code } = mailTo(NEW_EMAIL)!;
    expect(await act(startEmailChange, { current: PASSWORD, email: "another.settings@liber.test" })).toMatchObject({
      code: "RATE_LIMITED", message: `We just sent codes for ${NEW_EMAIL}. You can ask again in 1 minute.`,
    });
    await olderBy(tx, id, 61);
    expect(await act(resendEmailCodes)).toMatchObject({ message: "Sent. Only the newest codes work now." });
    expect(await act(confirmEmailChange, { new: code, to: NEW_EMAIL })).toMatchObject({ code: "INVALID" });
    await olderBy(tx, id, 3_601);
    expect(await act(confirmEmailChange, { new: mailTo(NEW_EMAIL)!.code, to: NEW_EMAIL })).toMatchObject({ code: "NOT_WAITING" });
    expect(await newAddressOf(id)).toBeNull();
  }));
});
