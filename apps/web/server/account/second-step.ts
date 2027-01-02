import { prisma } from "@liber/db";
import { audit } from "../audit";
import type { SessionUser } from "../authz";
import { inTransaction, type Tx } from "../core/db";
import { conflict, invalid } from "../core/errors";
import { notify } from "../notify/notify";
import { adminAuth, browserAuth, refused } from "./door";

/**
 * Admins see everybody's papers, so a password alone does not open that: each login also takes a code from an app on their
 * phone (TOTP, kept by Supabase Auth). Until it was entered the account has no admin role, see readPerson in session.ts.
 */
type Me = Pick<SessionUser, "adminStep" | "email" | "id">;

const factorsOf = (userId: string) => prisma.$queryRaw<{ id: string; works: boolean }[]>`
  SELECT id::text, status = 'verified' AS works FROM auth.mfa_factors WHERE user_id = ${userId}::uuid AND factor_type = 'totp' ORDER BY status = 'verified' DESC, created_at DESC`;

export const hasLoginCode = async (userId: string) => (await factorsOf(userId)).some(({ works }) => works);

/** A new secret for the app, as a picture to scan and as a key to type. It counts once a code from it was entered. */
export async function beginSecondStep({ adminStep, id }: Me) {
  if (adminStep !== "SET_UP") throw conflict("Your login code is set up already. Load the page again.");
  // What was begun before and never finished.
  for (const factor of await factorsOf(id)) await adminAuth().mfa.deleteFactor({ id: factor.id, userId: id });
  const { data, error } = await (await browserAuth()).mfa.enroll({ factorType: "totp", friendlyName: `LiberDoor ${new Date().toISOString()}`, issuer: "LiberDoor" });
  if (error) throw await refused(error, { doing: "set up a login code" });
  return { picture: data.totp.qr_code, secret: data.totp.secret };
}

/** The code from the phone. Every other login of this account that has not shown one ends. */
export async function takeLoginCode({ adminStep, id }: Me, code: string) {
  if (!adminStep) return; // the same form again, because our answer got lost on its way
  const [factor] = await factorsOf(id);
  if (!factor) throw conflict("Scan the picture first, then enter the code.");
  const { error } = await (await browserAuth()).mfa.challengeAndVerify({ code, factorId: factor.id });
  if (error?.code === "mfa_verification_failed") throw invalid("That's not the code. It changes every 30 seconds.", { code: "That's not the code. It changes every 30 seconds." });
  if (error) throw await refused(error, { doing: "check a login code" });
  if (factor.works) return;
  await inTransaction(async (tx) => {
    await audit(tx, { action: "admin.code_added", actorId: id, target: { id, type: "user" } });
    await notify(tx, "ADMIN_CODE_ADDED", id, { decision: new Date().toISOString() });
  });
}

/** Their phone is gone, or they are no admin any more. Supabase asks whoever has one for it before a new password, too. */
export const forgetLoginCodes = (tx: Tx, userIds: string[]) => tx.$executeRaw`DELETE FROM auth.mfa_factors WHERE user_id = ANY (${userIds}::uuid[])`;

/** The page that asks for the code, and then goes on to `next`. */
export const secondStepFor = (next: string) => `/login/code${next ? `?next=${encodeURIComponent(next)}` : ""}`;
