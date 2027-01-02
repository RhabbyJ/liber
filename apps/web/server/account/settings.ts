"use server";

import { prisma } from "@liber/db";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { avatarColorNames, avatarVariant } from "../../lib/avatar-variant";
import { TERMS_VERSION } from "../../lib/terms";
import { defaultPathForSessionUser } from "../auth-intent";
import { action } from "../core/action";
import { conflict, invalid } from "../core/errors";
import { clientIpFromHeaders } from "../rate-limit";
import { getSessionUser } from "../session";
import { closeAccount } from "../admin/accounts";
import { askForSellerAccess, introduce } from "./accounts";
import { askForAddress, checkAddressCode, newAddressOf, sendAddressCodesAgain } from "./addresses";
import { browserAuth, refused } from "./door";
import * as input from "./input";
import { changeMyName } from "./me";
import { changePassword } from "./passwords";
import { beginSecondStep, takeLoginCode } from "./second-step";
import { addSide } from "./sides";

const HOUR = 60 * 60;
const visitor = async () => ({ address: clientIpFromHeaders(await headers()) });

export const saveName = action({
  input: z.object({ name: input.fullName }), limit: { max: 20, name: "account-name", per: HOUR }, name: "account.name",
}, async ({ input: { name }, user }) => {
  if (name !== user.name) await changeMyName(user.id, name);
  refresh();
  return { message: "Saved" };
});

export const saveColor = action({
  input: z.object({ color: z.coerce.number().int().min(0).max(avatarColorNames.length - 1) }), limit: { max: 60, name: "account-color", per: HOUR }, name: "account.color",
}, async ({ input: { color }, user }) => {
  await prisma.user.update({ data: { avatarVariant: avatarVariant(color) }, select: { id: true }, where: { id: user.id } });
  refresh();
  return { message: "Saved" };
});

/** For an account whose sign-up broke off before this was written down. Everybody else has answered it already. */
export const chooseRole = action({
  input: z.object({ name: input.fullName, role: input.role }), limit: { max: 20, name: "account-role", per: HOUR }, name: "account.role",
}, async ({ input: introduction, user }) => {
  if (!user.roles.length && !user.adminStep) await introduce(user.id, introduction);
  const me = await getSessionUser();
  if (!me?.roles.length) throw conflict("This didn't work. Load the page again.");
  if (me.roles.includes("SELLER")) await askForSellerAccess(me.id);
  refresh(); // the navigation around the next page depends on the role
  return { next: defaultPathForSessionUser(me) };
});

/** Somebody who only buys sells as well from now on, or the other way round. On to the first step of that side. */
export const addMySide = action({
  input: z.object({ side: z.enum(["BUYER", "SELLER"]) }), limit: { max: 20, name: "account-side", per: HOUR }, name: "account.side",
}, async ({ input: { side }, user }) => {
  await addSide(user.id, side);
  refresh(); // the navigation around the next page depends on the role
  return { next: side === "SELLER" ? "/seller/properties/new" : "/buyer/profile" };
});

export const savePassword = action({ input: z.object({ current: input.password, password: input.newPassword }), name: "account.password" }, async ({ input: { current, password }, user }) => {
  await changePassword({ current, email: user.email, password, userId: user.id }, await visitor());
  refresh();
  return { message: "Password changed. Other devices are logged out." };
});

/** The terms have changed since they signed up. */
export const acceptTerms = action({ input: z.object({}), limit: { max: 20, name: "account-terms", per: HOUR }, name: "account.terms" }, async ({ user }) => {
  await prisma.user.update({ data: { termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION }, select: { id: true }, where: { id: user.id } });
  refresh();
});

export const setUpLoginCode = action({ input: z.object({}), limit: { max: 20, name: "account-login-code", per: HOUR }, name: "account.login-code-set-up" }, async ({ user }) => ({ data: await beginSecondStep(user) }));

/** Whoever gets here knows the password already, so the tries are few. */
export const enterLoginCode = action({ input: z.object({ code: input.loginCode, next: input.next }), limit: { max: 20, name: "login-code", per: HOUR }, name: "account.login-code" }, async ({ input: { code, next }, user }) => {
  await takeLoginCode(user, code);
  refresh(); // the navigation around the next page depends on the role
  return { next: next ?? "/admin" };
});

/** The browser logs out afterwards, see components/account/close-account.tsx. */
export const closeMyAccount = action({ input: z.object({}), limit: { max: 5, name: "account-close", per: HOUR }, name: "account.close" }, async ({ user }) => { await closeAccount(user.id); });

export const logOutOthers = action({ input: z.object({}), limit: { max: 20, name: "account-sessions", per: HOUR }, name: "account.sessions" }, async () => {
  const { error } = await (await browserAuth()).signOut({ scope: "others" });
  if (error) throw await refused(error, { doing: "log out other devices" });
  refresh();
  return { message: "Logged out everywhere else." };
});

export const startEmailChange = action({ input: z.object({ current: input.password, email: input.email }), name: "account.email" }, async ({ input: { current, email }, user }) => {
  await askForAddress(user, { email, password: current }, await visitor());
  refresh();
  return {};
});

export const resendEmailCodes = action({ input: z.object({}), name: "account.email-again" }, async ({ user }) => {
  try {
    await sendAddressCodesAgain(user);
    return { message: "Sent. Only the newest codes work now." };
  } finally {
    refresh(); // also when they are too old: then the dialog asks for the address again
  }
});

const someCode = z.preprocess((value) => (typeof value === "string" && !value.trim() ? undefined : value), input.code.optional());

/** One code or both at once: what was right counts, whatever happens to the other, and is not asked for twice. */
export const confirmEmailChange = action({
  input: z.object({ new: someCode, old: someCode, to: input.email }), name: "account.email-code",
}, async ({ input: { to, ...codes }, user }) => {
  const change = await newAddressOf(user.id);
  const given = (["old", "new"] as const).filter((which) => codes[which]);
  if (!given.length) throw invalid("Enter the code.", Object.fromEntries((change?.open ?? []).map((which) => [which, "Enter the code."])));
  try {
    // The same form again, because our answer got lost on its way: they have moved already.
    const isMoved = user.email === to;
    let left = isMoved ? null : change;
    for (const which of isMoved ? [] : given) {
      if (left && !left.open.includes(which)) continue;
      left = await checkAddressCode(user, { code: codes[which]!, which }, await visitor());
      if (!left) break;
    }
    return left ? {} : { message: `Your email is now ${isMoved ? to : change?.email ?? to}.` };
  } finally {
    refresh();
  }
});
