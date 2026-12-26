import type { SignupRole } from "@liber/validators/src/account";
import { dayKey } from "../../lib/format";
import { inTransaction } from "../core/db";
import type { AppError } from "../core/errors";
import { flash } from "../core/flash";
import { queueMail } from "../notify/notify";
import { accountByEmail, accountById, introduce, isCodeOnItsWay, isPasswordOf, lockOut, markOf, noMark, type Account } from "./accounts";
import { adminAuth, browserAuth, enter, linkTarget, refused, requireAuth, type AuthFailure, type BrowserAuth } from "./door";
import { beforeSignUp, evenly, noMailLeft, noMailSent, requireMail } from "./limits";
import { wait } from "./notes";

export type SignUp = { email: string; name: string; password: string; role: SignupRole };

/** As long as sending a mail takes, so an answer without one is not faster. */
export const MAIL_TAKES_MS = 1_200;
/** Whoever signs up again this soon has not come back to an older account: their form was sent twice. */
const JUST_NOW_MS = 10 * 60_000;
export const CODE_PAGE = "/signup/verify";

/**
 * Opens an account, or behaves exactly as if it did: whether an address already has one is only ever told to its own
 * mailbox. Returns the page to go to.
 */
export async function signUp({ email, name, password, role }: SignUp, { address, next }: { address: string; next?: string }): Promise<string> {
  const start = performance.now();
  await mailWorks();
  await beforeSignUp({ address, email });
  const auth = await browserAuth();
  const before = await accountByEmail(email);

  let mark: string | null;
  if (before && !before.confirmed) {
    mark = await signUpAgain(auth, before, { name, password, role });
  } else {
    const { data, error } = await auth.signUp({ email, options: { emailRedirectTo: linkTarget() }, password });
    const isTaken = error ? error.code === "user_already_exists" || error.code === "email_exists" : !data.user?.identities?.length;
    if (error && !isTaken) {
      const refusal = before ? await refused(error, { doing: "sign up", email }) : await refusedNew(error, email);
      if (refusal) throw await unsent(refusal, email);
      return signUp({ email, name, password, role }, { address, next });
    }
    if (isTaken) {
      const entered = await enterWith(auth, { email, name, password, role }, next);
      if (entered) return entered;
      if (before) await tellOwner(before.id);
      mark = null;
    } else {
      await introduce(data.user!.id, { name, role });
      // Supabase asks for no confirmation: they are in.
      if (data.session) return enter(auth, data.user!.id, { first: true, next });
      mark = await markOf(data.user!.id, password);
    }
  }
  await wait({ email, kind: "signup", mark: mark ?? noMark(), name, next, role, sent: Date.now() });
  await evenly(start, MAIL_TAKES_MS);
  return CODE_PAGE;
}

/**
 * Nobody has proved this address yet, so the last one to sign up with it counts: their password, their name, and only
 * the newest code. Supabase itself would keep the first password, which may be a stranger's.
 */
async function signUpAgain(auth: BrowserAuth, before: Account, { name, password, role }: Omit<SignUp, "email">) {
  // The same person twice within a minute keeps the code that is on its way: a new password would end it.
  if (!isCodeOnItsWay(before) || !await isPasswordOf(before.id, password)) {
    const { error } = await adminAuth().updateUserById(before.id, { password });
    if (error) throw await unsent(await refused(error, { doing: "set the password of an unconfirmed sign-up" }), before.email);
    if ((await accountById(before.id))?.confirmed) {
      // Whoever reads its mail has confirmed it in this very moment, so its password was not ours to set.
      await lockOut(before.id);
      await tellOwner(before.id);
      return null;
    }
  }
  await sendSignupCode(auth, before.email);
  await introduce(before.id, { name, role });
  return markOf(before.id, password);
}

/** Whoever has to look for another password has had no mail yet. */
async function unsent(refusal: AppError, email: string) {
  if (refusal.errors?.password) await noMailSent(email);
  return refusal;
}

/**
 * Asked before anything is counted. While Supabase is away or sends nothing, nobody uses up a try, and everybody hears the
 * same, whatever address they typed.
 */
export async function mailWorks() {
  await requireAuth();
  await requireMail();
}

/** Sends a code, unless the last one is still on its way. */
export async function sendSignupCode(auth: BrowserAuth, email: string) {
  const { error } = await auth.resend({ email, options: { emailRedirectTo: linkTarget() }, type: "signup" });
  if (error && !await isOnItsWay(error, email)) throw await refused(error, { doing: "send a sign-up code", email });
}

const isMailLimit = ({ code }: AuthFailure) => code === "over_email_send_rate_limit";

/** Supabase sends one mail a minute to an address. Then the last code is still good, and nothing is wrong. */
export async function isOnItsWay(error: AuthFailure, email: string) {
  const sent = isMailLimit(error) ? (await accountByEmail(email))?.signupCodeAt : null;
  // Two minutes, because its clock is not ours.
  return Boolean(sent && Date.now() - sent.getTime() < 2 * 60_000);
}

/**
 * Why nobody could sign up with an address that had no account. Null when it has one by now: the same form was sent
 * twice, and the other one was faster.
 */
export async function refusedNew(error: AuthFailure, email: string) {
  if (await accountByEmail(email)) return null;
  // Not about this address, which never got a mail, so about all of them.
  return isMailLimit(error) ? noMailLeft(error) : refused(error, { doing: "sign up", email });
}

/** They forgot that they have an account and typed its password: that is all it takes. */
async function enterWith(auth: BrowserAuth, { email, name, password, role }: SignUp, next?: string) {
  const { data, error } = await auth.signInWithPassword({ email, password });
  if (error) return null;
  // Only does something when their first sign-up broke off before it was written down.
  await introduce(data.user.id, { name, role });
  const first = Date.now() - Date.parse(data.user.created_at) < JUST_NOW_MS;
  const page = await enter(auth, data.user.id, { first, next });
  if (!first) await flash("You already have an account, so we logged you in.");
  return page;
}

/** Once a day at most, however often somebody tries. */
export async function tellOwner(userId: string) {
  await inTransaction((tx) => queueMail(tx, { eventKey: `SIGNUP_AGAIN:${dayKey(new Date())}`, href: "/login", kind: "SIGNUP_AGAIN", subjectId: userId, userId }));
}
