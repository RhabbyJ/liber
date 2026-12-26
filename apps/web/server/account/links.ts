import { invalid } from "../core/errors";
import { flash } from "../core/flash";
import { reach } from "../core/outage";
import { accountById } from "./accounts";
import { newAddressOf } from "./addresses";
import { goOnAfter, proven, refusedLink, undoOthers } from "./codes";
import { browserAuth, enter, heldByAnother, passingAuth, refused, signedInHere } from "./door";
import { beforeLink, beforeLogin } from "./limits";
import { waiting } from "./notes";
import { linkBehind, type Link } from "./tokens";

/** Somebody opens a link. Its page says whether it is good, so every look counts as a try. */
export async function openedLink({ token, type }: { token: unknown; type: unknown }, { address }: { address: string }) {
  if (!token) return null;
  await reach(beforeLink({ address }));
  return linkBehind(token, type);
}

/** This browser signed up with this address, so nobody is led into an account they never heard of. */
export async function signedUpHere({ email }: Link) {
  const note = await waiting();
  return note?.kind === "signup" && note.email === email ? note : null;
}

/** Without a link it says that the link no longer works, and has the way on for whoever is logged in and whoever is not. */
export const LINK_PAGE = "/auth/confirm";
/** One of the two mailboxes is confirmed, the other one is still missing. */
export const ONE_LEFT_PAGE = `${LINK_PAGE}?left=1`;

/**
 * The link of a sign-up. Anywhere but in the browser of the sign-up it takes the password too: a link alone must not
 * put anybody into an account, theirs or somebody else's.
 */
export async function confirmSignUp({ link, password }: { link: Link; password?: string }, { address }: { address: string }) {
  const { email, token } = link;
  const auth = await browserAuth();
  const note = await signedUpHere(link);
  if (!note) {
    // This browser signed up when the page was opened, so it asked for no password. By now it is done, here or in another tab.
    if (!password) return await signedInHere() === link.userId ? enter(auth, link.userId, { first: true }) : LINK_PAGE;
    await beforeLogin({ address, email, known: false });
    const { data, error } = await auth.signInWithPassword({ email, password });
    // Confirmed already, perhaps by this very form, whose answer got lost on its way.
    if (!error) return enter(auth, data.user.id, { first: true });
    if (error.code === "invalid_credentials") throw invalid("Wrong password.", { password: "That's not the password you signed up with." });
    if (error.code === "user_banned") throw await refusedLink(error, email);
    // What Supabase says to the right password when only the confirmation is missing.
    if (error.code !== "email_not_confirmed") throw await refused(error, { doing: "check the password of a sign-up" });
  } else await undoOthers(link.userId, note);
  const { data, error } = await auth.verifyOtp({ token_hash: token, type: "signup" });
  if (!error) return note ? proven(data.user!.id, note) : enter(auth, data.user!.id, { first: true });
  const page = note && await goOnAfter(error);
  if (page) return page;
  throw await refusedLink(error, email);
}

/** The link for a new address, in either mailbox. Wherever it is opened, it logs nobody in. */
export async function confirmAddress(link: Link) {
  const passing = await passingAuth();
  const { data, error } = await passing.verifyOtp({ token_hash: link.token, type: "email_change" });
  if (data?.session) await passing.signOut({ scope: "local" });
  const [account, change] = await Promise.all([accountById(link.userId), newAddressOf(link.userId)]);
  const isMoved = account !== null && account.email !== link.email;
  if (error) {
    // Confirmed before, perhaps by this very form, whose answer got lost on its way: then there is nothing to refuse.
    const isConfirmed = error.code === "otp_expired" && (isMoved || (change && !change.open.includes(link.sentTo === link.email ? "old" : "new")));
    if (!isConfirmed) throw await refusedLink(error, link.email);
  }
  if (!isMoved) return ONE_LEFT_PAGE;
  await flash("Your email address is changed.");
  return await signedInHere() === link.userId ? "/account" : "/login";
}

/** Supabase's own links come back with a code that only the browser which asked for the mail can use. */
export async function enterByReturnedCode(code: string) {
  const auth = await browserAuth();
  const { data, error } = await auth.exchangeCodeForSession(code);
  if (error) return null;
  const userId = data.user.id;
  if ((data as { redirectType?: string | null }).redirectType === "recovery") return proven(userId, { email: "", kind: "recovery", mark: "", sent: 0 });
  const note = await waiting();
  const account = await accountById(userId);
  if (!account) throw heldByAnother();
  return note?.kind === "signup" && note.email === account.email ? proven(userId, note) : enter(auth, userId, { first: account.isNew });
}
