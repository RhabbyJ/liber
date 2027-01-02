import { AppError, invalid } from "../core/errors";
import { flash } from "../core/flash";
import { reach } from "../core/outage";
import { accountByEmail, accountById, isPasswordOf, markOf, noMark, signupRole, undoSignUp, type Account } from "./accounts";
import { CODE_WORKS_MS, FORGOT_CODE_PAGE, refusedLink, sendOnce, tooOld } from "./codes";
import { adminAuth, browserAuth, enter, passingAuth, refused, signedInHere, suspended, type BrowserAuth } from "./door";
import { beforeLogin, evenly } from "./limits";
import { allowNewPassword, isKnownHere, newPasswordFor, wait, waiting, type NewPassword } from "./notes";
import { CODE_PAGE, MAIL_TAKES_MS, sendSignupCode } from "./sign-up";
import { linkBehind, type Link } from "./tokens";

/** Longer than checking a password takes, so the answer does not tell whether there was one to check. */
const WRONG_LOGIN_TAKES_MS = 500;

const wrongLogin = () => invalid("Wrong email or password.", { password: "Wrong email or password." });

/** Email and password. Returns the page to go to. */
export async function logIn({ email, password }: { email: string; password: string }, { address, next }: { address: string; next?: string }) {
  const start = performance.now();
  await beforeLogin({ address, email, known: await isKnownHere(email) });
  const auth = await browserAuth();
  const { data, error } = await auth.signInWithPassword({ email, password });
  if (!error) return enter(auth, data.user.id, { next });
  // Supabase says this only after the password was right.
  if (error.code === "email_not_confirmed") return stillToConfirm(auth, { email, password }, next);
  if (error.code === "user_banned") {
    const account = await accountByEmail(email);
    if (account && await isPasswordOf(account.id, password)) throw suspended(account.person?.suspendedReason ?? null);
  } else if (error.code !== "invalid_credentials" && error.code !== "validation_failed") {
    throw await refused(error, { doing: "log in" });
  }
  await evenly(start, WRONG_LOGIN_TAKES_MS);
  throw wrongLogin();
}

/** The sign-up was never finished. The last code stays good for an hour, and a new one would only make it useless. */
async function stillToConfirm(auth: BrowserAuth, { email, password }: { email: string; password: string }, next?: string) {
  const account = await accountByEmail(email);
  if (!account) throw wrongLogin();
  const sent = account.signupCodeAt?.getTime() ?? 0;
  const isStillGood = Date.now() - sent < CODE_WORKS_MS;
  if (!isStillGood) await sendSignupCode(auth, email);
  const { name, roles = [] } = account.person ?? {};
  const mark = await markOf(account.id, password) ?? noMark();
  await wait({ email, kind: "signup", mark, name, next, role: signupRole(roles), sent: isStillGood ? sent : Date.now() });
  return CODE_PAGE;
}

/** Looks the same for every address. Returns the page to go to. */
export async function forgotPassword(email: string, { address, next }: { address: string; next?: string }) {
  const start = performance.now();
  await wait({ email, kind: "recovery", mark: "", next, sent: await sendOnce({ email, kind: "recovery" }, { address }) });
  await evenly(start, MAIL_TAKES_MS);
  return FORGOT_CODE_PAGE;
}

const SAVED = "Your new password is saved.";

/** Their code or link was used up here, for a password that was refused, and they are still in. */
const mayTryAgain = async (right: NewPassword | null, userId: string) => Boolean(right && !right.token && right.userId === userId && await signedInHere() === userId);

/** Whose password may be chosen in this browser without the old one. */
export async function mayChoosePassword() {
  const right = await newPasswordFor();
  if (!right) return null;
  const account = await reach(accountById(right.userId));
  return (right.token ? await linkBehind(right.token, "recovery") : await mayTryAgain(right, right.userId)) ? account : null;
}

/**
 * After a code, or with the `link` whose page the form stands on. Either is used up only now. Everybody else who is
 * logged in to this account is out. Returns the page to go to.
 */
export async function chooseNewPassword(password: string, { address, link }: { address: string; link: Link | null }) {
  const right = await newPasswordFor();
  // Without either, this form may have done its work already.
  const { token, userId } = link ?? right ?? { token: undefined, userId: await signedInHere() };
  const account = userId ? await accountById(userId) : null;
  const tooLate = link ? tooOld() : new AppError("TOO_LATE", "Your code was already used, or it's too old.");
  if (!account) throw tooLate;
  const auth = await browserAuth();
  const note = await waiting();
  const first = !link && note?.kind === "signup";
  const next = note?.email === account.email ? note.next : undefined;

  const isProven = (token && await spend(auth, token, account)) || await mayTryAgain(right, account.id);
  if (!isProven) {
    // Used up, perhaps by this very form, whose answer got lost on its way. Then the password is set, and opens the door.
    const page = await logIn({ email: account.email, password }, { address, next }).catch((error: unknown) => {
      throw error instanceof AppError && error.code === "INVALID" ? tooLate : error;
    });
    // The session that came with the lost answer. Nobody shall wonder which other device that is.
    await auth.signOut({ scope: "others" });
    if (!first) await flash(SAVED);
    return page;
  }

  const { error: answer } = await auth.updateUser({ password });
  // An admin without their phone. The mailbox has proved who they are, and the admin pages ask for the code all the same.
  const isAdmin = answer?.code === "insufficient_aal";
  if (isAdmin) await putPassword(auth, { email: account.email, password, userId: account.id });
  const error = isAdmin ? null : answer;
  // Their old one after all: it works, which is what they came for.
  if (error && error.code !== "same_password") throw await refused(error, { doing: "set a new password" });
  if (error) await auth.signOut({ scope: "others" });
  const page = await enter(auth, account.id, { first, next });
  if (!first) await flash(SAVED);
  return page;
}

/** False when it was used before, or is too old. */
async function spend(auth: BrowserAuth, token: string, { confirmed, email, id }: Account) {
  // This confirms the address. Whoever signed up with it before may have been a stranger.
  if (!confirmed) await undoSignUp(id);
  const { error } = await auth.verifyOtp({ token_hash: token, type: "recovery" });
  if (error?.code === "otp_expired") return false;
  if (error) throw await refusedLink(error, email);
  // Should the password be refused, the next one needs no new code.
  await allowNewPassword({ userId: id });
  return true;
}

/** From the account page. Every other device is logged out. */
export async function changePassword({ current, email, password, userId }: { current: string; email: string; password: string; userId: string }, { address }: { address: string }) {
  const auth = await browserAuth();
  try {
    await requirePassword({ email, password: current }, { address });
  } catch (error) {
    // The same form again, because our answer got lost on its way: the new password is set already.
    if (!(error instanceof AppError) || error.code !== "INVALID" || !await isPasswordOf(userId, password)) throw error;
    return void await auth.signOut({ scope: "others" });
  }
  // Supabase wants the present one, too, so nobody at an open computer can go past this form.
  const { error } = await auth.updateUser({ current_password: current, password });
  if (!error) return;
  if (error.code === "same_password") throw invalid("That's the password you have now.", { password: "That's the password you have now." });
  // Supabase can be set to ask people to log in again first. They just gave their password, which is the same.
  if (error.code !== "insufficient_aal" && error.code !== "reauthentication_needed") throw await refused(error, { doing: "change a password" });
  await putPassword(auth, { email, password, userId });
}

/** In our own name, for somebody who has proved already that the account is theirs. It ends every login, so this one begins anew. */
async function putPassword(auth: BrowserAuth, { email, password, userId }: { email: string; password: string; userId: string }) {
  const { error: failed } = await adminAuth().updateUserById(userId, { password });
  if (failed) throw await refused(failed, { doing: "change a password" });
  const { error: lost } = await auth.signInWithPassword({ email, password });
  if (lost) throw await refused(lost, { doing: "log in after changing a password" });
}

/** Somebody at an open laptop is not the owner. Counted like logging in. */
export async function requirePassword({ email, password }: { email: string; password: string }, { address }: { address: string }) {
  await beforeLogin({ address, email, known: true });
  const auth = await passingAuth();
  const { error } = await auth.signInWithPassword({ email, password });
  if (!error) return void await auth.signOut({ scope: "local" });
  if (error.code !== "invalid_credentials") throw await refused(error, { doing: "check a password" });
  throw invalid("That's not your password.", { current: "That's not your password." });
}
