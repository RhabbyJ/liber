import { redirect } from "next/navigation";
import { randomBytes } from "node:crypto";
import { isAuthOutage } from "../auth-client";
import { AppError, invalid } from "../core/errors";
import { reportError } from "../core/report";
import { accountByEmail, accountById, introduce, undoSignUp } from "./accounts";
import { adminAuth, browserAuth, enter, linkTarget, refused, signedInHere, suspended, type AuthFailure } from "./door";
import { beforeCode, beforeMail, beforeSignUp, evenly } from "./limits";
import { allowNewPassword, wait, waiting, type Waiting } from "./notes";
import { isOnItsWay, MAIL_TAKES_MS, mailWorks, refusedNew, sendSignupCode, tellOwner } from "./sign-up";
import { linkOfCode } from "./tokens";

const NEW_PASSWORD_PAGE = "/reset-password";
export const FORGOT_CODE_PAGE = "/forgot-password/verify";
export const CODE_WORKS_MS = 60 * 60_000;

/** What this browser has to finish. When it did so already, in another tab or a moment ago, the person is inside and goes on. */
async function unfinished() {
  const note = await waiting();
  if (note) return note;
  const userId = await signedInHere();
  if (userId) redirect(await enter(await browserAuth(), userId, { first: true }));
  throw pageTooOld();
}
const pageTooOld = () => new AppError("NOT_WAITING", "This page is too old. Go to Log in and start again.");

const wrongCode = () => invalid("That code isn't right, or it's too old.", { code: "That code isn't right, or it's too old. Only the newest one works." });
/** Longer than looking a code up takes, so the answer does not tell whether there was one. */
const WRONG_CODE_TAKES_MS = 300;

/** The code from the mail. Returns the page to go to. */
export async function checkCode(code: string, { address }: { address: string }) {
  const start = performance.now();
  const note = await unfinished();
  await beforeCode({ address, email: note.email });
  const link = await linkOfCode(note.email, code);
  // The mail decides, not the page: whoever asked for a new password and then signed up as well may get the first mail last.
  if (link?.kind === "recovery") {
    const person = (await accountById(link.userId))?.person;
    if (person?.status === "SUSPENDED") throw suspended(person.suspendedReason);
    // Used up only together with the new password, so a lost answer or a closed page costs nobody another code.
    if (note.kind !== "recovery") await wait({ ...note, kind: "recovery" });
    await allowNewPassword(link);
    return NEW_PASSWORD_PAGE;
  }
  if (link) await undoOthers(link.userId, note);
  const { data, error } = await (await browserAuth()).verifyOtp({ email: note.email, token: code, type: link?.kind ?? note.kind });
  if (!error) return proven(data.user!.id, note);
  const page = await goOnAfter(error);
  if (page) return page;
  const refusal = await refusedCode(error, { email: note.email, isTheirs: Boolean(link) });
  await evenly(start, WRONG_CODE_TAKES_MS);
  throw refusal;
}

/** What Supabase says to a code or link that does not open the door. */
export async function refusedCode(error: AuthFailure, { email, isTheirs }: { email: string; isTheirs: boolean }) {
  if (isAuthOutage(error)) return refused(error, { doing: "check a code" });
  // Said to a wrong code, too. Only whoever reads the account's mail may know that it is suspended, and why.
  if (error.code === "user_banned" && isTheirs) return suspended((await accountByEmail(email))?.person?.suspendedReason ?? null);
  return wrongCode();
}

export const tooOld = () => new AppError("OLD_LINK", "This link was already used, or it's too old.");

/** Whoever has a link that was still good a moment ago reads the mail of that account. */
export async function refusedLink(error: AuthFailure, email: string) {
  const refusal = await refusedCode(error, { email, isTheirs: true });
  return refusal.code === "INVALID" ? tooOld() : refusal;
}

/** Before a code or link confirms the address: was the last one to sign up with it somebody else? Then nothing of theirs stays. */
export async function undoOthers(userId: string, { mark }: Waiting) {
  if ((await accountById(userId))?.mark !== mark) await undoSignUp(userId);
}

/** The mailbox is theirs and Supabase has signed this browser in. What is left before they are inside? */
export async function proven(userId: string, note: Waiting) {
  const auth = await browserAuth();
  const account = await accountById(userId);
  if (account?.isNew) {
    // The password is the one typed in this browser, so nothing is left.
    const isTheirs = account.mark === note.mark;
    if (!isTheirs) {
      // Supabase's own links confirm the address before we hear of it, and a stranger may have been faster.
      await undoSignUp(userId);
      await auth.signOut({ scope: "others" });
    }
    if (note.name && note.role) await introduce(userId, { name: note.name, role: note.role });
    if (isTheirs) return enter(auth, userId, { first: true, next: note.next });
  } else if (note.kind === "signup") {
    // This browser signed up with an address whose account is long in use. Its name, its roles and its password stay.
    return enter(auth, userId, { next: note.next });
  }
  await allowNewPassword({ userId });
  return NEW_PASSWORD_PAGE;
}

/** Another mail. The page says the same whether the address needed one or not. */
export async function sendAgain({ address }: { address: string }) {
  const start = performance.now();
  const note = await unfinished();
  await wait({ ...note, sent: await sendOnce(note, { address }) });
  await evenly(start, MAIL_TAKES_MS);
}

/** Sends a code, except when the last one is still on its way. Returns when it went out. */
export async function sendOnce(to: Pick<Waiting, "email" | "kind">, { address }: { address: string }) {
  await mailWorks();
  const last = await beforeMail({ address, ...to });
  if (last) return last;
  await sendCode(to);
  return Date.now();
}

/**
 * Supabase sends one when the address has an account that needs it, and answers the same when not. So a mail that
 * could not go out is only reported to us, never told: it would say that there is an account. It is asked for every
 * address, because that leaves a cookie, and one that is missing would say it, too.
 */
async function sendCode({ email, kind }: Pick<Waiting, "email" | "kind">) {
  const auth = await browserAuth();
  const { error } = kind === "recovery"
    ? await auth.resetPasswordForEmail(email, { redirectTo: linkTarget() })
    : await auth.resend({ email, options: { emailRedirectTo: linkTarget() }, type: "signup" });
  if (error && !(kind === "signup" && await isOnItsWay(error, email))) await reportError(`Supabase Auth refused: send a code (${kind}).`, error);
}

/** "Wrong address?" on the code page, which says `from`: the sign-up moves to the right one. Returns the page to go to, if there is one. */
export async function correctAddress({ email, from }: { email: string; from: string }, { address }: { address: string }): Promise<string | null> {
  const start = performance.now();
  const note = await unfinished();
  if (note.kind !== "signup" || !note.name || !note.role) throw pageTooOld();
  // Corrected already, by this form or in another tab.
  if (email === note.email && email !== from) return null;
  // Somebody else signed up in this browser meanwhile: their sign-up must not move to this address.
  if (from !== note.email) throw pageTooOld();
  if (email === note.email) throw invalid("That's the address we already use.", { email: "That's the address we already use." });
  await mailWorks();
  await beforeSignUp({ address, email });
  const auth = await browserAuth();
  const [mine, there] = await Promise.all([accountByEmail(note.email), accountByEmail(email)]);
  if (there) {
    // Its owner hears of it. Or somebody signed up with it and never confirmed: then it belongs to whoever has the code, see proven().
    if (there.confirmed) await tellOwner(there.id);
    await sendCode({ email, kind: "signup" });
  } else if (mine && !mine.confirmed && mine.mark === note.mark) {
    const { error } = await adminAuth().updateUserById(mine.id, { email });
    if (error) throw await refused(error, { doing: "correct the address of a sign-up", email });
    await sendSignupCode(auth, email);
  } else {
    // The first address has an account, which only its owner may know. This is a new sign-up, whose password they choose after the code.
    const { data, error } = await auth.signUp({ email, options: { emailRedirectTo: linkTarget() }, password: randomBytes(32).toString("base64url") });
    if (error) {
      const refusal = await refusedNew(error, email);
      if (refusal) throw refusal;
      return correctAddress({ email, from }, { address });
    }
    await introduce(data.user!.id, { name: note.name, role: note.role });
    if (data.session) {
      await wait({ ...note, email });
      return proven(data.user!.id, note);
    }
  }
  await wait({ ...note, email, sent: Date.now() });
  await evenly(start, MAIL_TAKES_MS);
  return null;
}

/**
 * The link in the mail was opened somewhere else, and the password typed here is the account's. Only while that mail is
 * new, whatever this page says it sent: left open on a borrowed computer it must not turn into somebody's account the
 * next day.
 */
async function confirmedElsewhere() {
  const note = await waiting();
  const account = note?.kind === "signup" ? await accountByEmail(note.email) : null;
  if (!note || !account?.confirmed || account.mark !== note.mark) return null;
  return Date.now() - (account.signupCodeAt?.getTime() ?? 0) < CODE_WORKS_MS ? { account, note } : null;
}

/** For the open code page, which asks now and then and moves on by itself. */
export const isConfirmedElsewhere = async () => Boolean(await confirmedElsewhere());

/** Whoever hears that a code or link is used up may have used it: in another tab, or with this very form, whose answer got lost. */
export const goOnAfter = async (error: AuthFailure) => (error.code === "otp_expired" ? goOnHere() : null);

export async function goOnHere() {
  const found = await confirmedElsewhere();
  if (!found) return null;
  // The password was checked and the mailbox proven, so this browser gets its session without typing anything twice.
  const { data, error } = await adminAuth().generateLink({ email: found.account.email, type: "magiclink" });
  if (error) throw await refused(error, { doing: "go on after the link was opened elsewhere" });
  const auth = await browserAuth();
  const { error: failed } = await auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "email" });
  if (failed && failed.code !== "otp_expired") throw await refusedCode(failed, { email: found.account.email, isTheirs: true });
  // Another password since we looked: its owner has logged everybody out, and that means this browser, too.
  if (failed || (await accountById(found.account.id))?.mark !== found.note.mark) {
    await auth.signOut({ scope: "local" });
    return null;
  }
  return enter(auth, found.account.id, { first: true, next: found.note.next });
}
