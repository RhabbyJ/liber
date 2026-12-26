"use server";

import { z } from "zod";
import { checkCode, correctAddress, goOnHere, sendAgain, tooOld } from "./codes";
import { guestAction } from "./guest";
import * as input from "./input";
import { confirmAddress, confirmSignUp } from "./links";
import { chooseNewPassword, forgotPassword, logIn } from "./passwords";
import { signUp } from "./sign-up";
import { openLink } from "./tokens";

/** The link whose page the form stands on, see sealLink(). */
const link = z.string().max(2_000);
const opened = (sealed: string) => {
  const link = openLink(sealed);
  if (!link) throw tooOld();
  return link;
};

export const submitSignUp = guestAction({
  input: z.object({ email: input.email, name: input.fullName, next: input.next, password: input.newPassword, role: input.role }), name: "account.sign-up",
}, ({ address, input: { next, ...who } }) => signUp(who, { address, next }));

export const submitLogIn = guestAction({
  input: z.object({ email: input.email, next: input.next, password: input.password }), name: "account.log-in",
}, ({ address, input: { next, ...who } }) => logIn(who, { address, next }));

export const submitCode = guestAction({ input: z.object({ code: input.code }), name: "account.code" }, ({ address, input: { code } }) => checkCode(code, { address }));

export const resendCode = guestAction({ input: z.object({}), name: "account.code-again" }, async ({ address }) => {
  await sendAgain({ address });
  return { message: "Sent. Only the code from the newest email works." };
});

export const correctEmail = guestAction({ input: z.object({ email: input.email, from: input.email }), name: "account.correct-email" }, async ({ address, input }) => {
  const page = await correctAddress(input, { address });
  return { message: `Sent to ${input.email}.`, page };
});

/** The open code page calls this once the link was used somewhere else. */
export const continueHere = guestAction({ input: z.object({}), name: "account.continue" }, () => goOnHere());

export const submitForgot = guestAction({
  input: z.object({ email: input.email, next: input.next }), name: "account.forgot",
}, ({ address, input: { email, next } }) => forgotPassword(email, { address, next }));

export const submitNewPassword = guestAction({
  input: z.object({ link: link.optional(), password: input.newPassword }), name: "account.new-password",
}, ({ address, input: { link, password } }) => chooseNewPassword(password, { address, link: link === undefined ? null : opened(link) }));

export const submitLink = guestAction({
  input: z.object({ link, password: input.password.optional() }), name: "account.link",
}, ({ address, input: { link, password } }) => confirmSignUp({ link: opened(link), password }, { address }));

export const submitAddressLink = guestAction({ input: z.object({ link }), name: "account.address-link" }, ({ input: { link } }) => confirmAddress(opened(link)));
