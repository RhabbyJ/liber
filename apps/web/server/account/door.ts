import { prisma } from "@liber/db";
import { headers } from "next/headers";
import { fetchWithin, isAuthOutage, passingAuthOf } from "../auth-client";
import { pathForSignedInAuthIntent } from "../auth-intent";
import { AppError, invalid, unavailable } from "../core/errors";
import { reportError } from "../core/report";
import { configuredSiteOrigin } from "../site-origin";
import { createSupabaseAdminClient, sessionAuth } from "../supabase";
import { accountById, askForSellerAccess, isHeldByAnother } from "./accounts";
import { forget, rememberHere } from "./notes";
import { writeToUs } from "./support";

const notSetUp = () => unavailable(new Error("Supabase is not configured."));

/** Signs this browser in and out: what it does lands in the person's cookies. */
export async function browserAuth() {
  const auth = await sessionAuth();
  if (!auth) throw notSetUp();
  return auth;
}
export type BrowserAuth = Awaited<ReturnType<typeof browserAuth>>;

export function adminAuth() {
  const client = createSupabaseAdminClient();
  if (!client) throw notSetUp();
  return client.auth.admin;
}

/** Checks a password or a code without touching anybody's cookies. */
export async function passingAuth() {
  const auth = passingAuthOf(await headers());
  if (!auth) throw notSetUp();
  return auth;
}

/** Does Supabase Auth answer at all? Asked with the key everything else here uses: without one the real one refuses even this question. */
export async function requireAuth() {
  const answer = await fetchWithin(2_000)(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, { headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "" } })
    .catch((error: unknown) => { throw unavailable(error); });
  if (!answer.ok) throw unavailable(new Error(`Supabase Auth answered ${answer.status}.`));
}

/** Where Supabase's own links come back to. The templates we set up lead to /auth/confirm instead. */
export function linkTarget() {
  const origin = configuredSiteOrigin();
  return origin ? `${origin}/auth/callback` : undefined;
}

export type AuthFailure = { code?: string; name?: string; reasons?: string[]; status?: number };

/**
 * What Supabase would not do, as a refusal in our words. `email`: the address they typed in this form, for the faults that
 * are about it. Everything unexpected is reported and is never the person's fault.
 */
export async function refused(error: AuthFailure, { doing, email }: { doing: string; email?: string }): Promise<AppError> {
  if (error.code === "weak_password") return invalidPassword(error.reasons?.includes("pwned")
    ? "This password has leaked somewhere before. Choose another one."
    : "This password is too easy to guess. Make it longer.");
  if (email && (error.code === "validation_failed" || error.code === "email_address_invalid")) return invalid(TYPO, { email: TYPO });
  if (error.code === "signup_disabled") return new AppError("UNAVAILABLE", `LiberDoor takes no new accounts right now.${writeToUs()}`);
  if (error.code === "over_email_send_rate_limit") return new AppError("RATE_LIMITED", "We can't send more email right now. Try again in a few minutes.", { retryAfter: 300 });
  if (email && error.status !== 429 && await isHeldByAnother(email)) return heldByAnother();
  await reportError(`Supabase Auth refused: ${doing}.`, error);
  return unavailable();
}

const TYPO = "This address doesn't work. Check it for typos.";
const invalidPassword = (message: string) => invalid(message, { password: message });

/** An older account uses the address, and only a person can find out whose it is. See docs/sections/auth-access.md. */
export const heldByAnother = () => new AppError("NEEDS_CHECK", `We have to check something before this address can be used.${writeToUs()}`);

/** What an account that its owner has closed says as its reason. */
export const CLOSED = "You closed this account.";
/** So long a closed account can come back. Then its data is deleted, see erase.ts. */
export const COMES_BACK_DAYS = 30;
export const suspended = (reason: string | null) => new AppError(
  "SUSPENDED", reason === CLOSED ? `${CLOSED}${writeToUs().replace(/\.$/, " if you want it back.")}` : `This account is suspended.${reason ? ` Reason: ${reason.trim().replace(/[.\s]*$/, ".")}` : ""}${writeToUs()}`,
);

/**
 * Supabase let somebody in. Now LiberDoor: are they the person this account belongs to, and may they be here? If not, they
 * are signed out again and told why. Returns the page to go to.
 */
export async function enter(auth: BrowserAuth, userId: string, { first = false, next }: { first?: boolean; next?: string } = {}) {
  const account = await accountById(userId);
  if (account?.person?.status !== "ACTIVE") {
    await auth.signOut({ scope: "local" });
    throw account?.person ? suspended(account.person.suspendedReason) : heldByAnother();
  }
  const { roles } = account.person;
  if (roles.includes("SELLER")) await askForSellerAccess(userId);
  await rememberHere(account.email);
  await forget();
  return pathForSignedInAuthIntent({ roles }, { first, next });
}

/** Who is logged in in this browser. */
export async function signedInHere() {
  const { data, error } = await (await browserAuth()).getClaims();
  if (error && isAuthOutage(error)) throw unavailable(error);
  return data?.claims.sub ?? null;
}

/** Ends this session and no other. Also while Supabase is away: a session that is not in the database lets nobody in. */
export async function logOut() {
  const auth = await browserAuth();
  const { data } = await auth.getClaims();
  const { error } = await auth.signOut({ scope: "local" });
  if (error && data?.claims.session_id) await prisma.$executeRaw`DELETE FROM auth.sessions WHERE id = ${data.claims.session_id}::uuid`;
  await forget();
}
