import { prisma } from "@liber/db";
import { reportError } from "../core/report";
import { deleteCustomer, hasStripe, isLive, isMissing, readVerification, redactVerification } from "../payments/stripe";

/** So long Stripe keeps the pictures of an ID check that nobody has finished. */
const UNFINISHED_DAYS = 90;

/** Stripe deletes the pictures, the numbers and the face. Asked twice, it refuses the second time. */
async function redact(sessionId: string) {
  try {
    await redactVerification(sessionId);
  } catch (error) {
    if (!isMissing(error) && !(await readVerification(sessionId)).redaction) throw error;
  }
}

/** Somebody shows another ID instead. Nothing here knows of the former one any more, so a person has to hear when this fails. */
export const forgetFormer = (sessionId: string) =>
  redact(sessionId).catch((error: unknown) => reportError(`An ID that was replaced could not be deleted at Stripe. Redact ${sessionId} there.`, error));

/** That it was paid, and how it ended, stays there and here. */
async function forgetId({ id, verificationSessionId }: { id: string; verificationSessionId: string }) {
  await redact(verificationSessionId);
  await prisma.identityCheck.updateMany({ data: { redactedAt: new Date() }, where: { id, verificationSessionId } });
}

/** Everything that Stripe knows of somebody whose account is being deleted. Bills stay there as long as the law wants them. */
export async function forgetAtStripe(userId: string) {
  if (!hasStripe()) return;
  const [checks, plans] = await Promise.all([
    prisma.identityCheck.findMany({ select: { id: true, verificationSessionId: true }, where: { isLive: isLive(), redactedAt: null, userId, verificationSessionId: { not: null } } }),
    prisma.sellerSubscription.findMany({ distinct: ["customerId"], select: { customerId: true }, where: { isLive: isLive(), userId } }),
  ]);
  for (const { id, verificationSessionId } of checks) await forgetId({ id, verificationSessionId: verificationSessionId! });
  for (const { customerId } of plans) await deleteCustomer(customerId).catch((error: unknown) => { if (!isMissing(error)) throw error; });
}

/**
 * IDs that nobody needs at Stripe any more: the check ran out, was refunded or was never finished. One that counts stays, because the
 * address on it verifies the next home.
 */
export async function forgetOldIds(deadline: number) {
  if (!hasStripe()) return 0;
  const old = await prisma.$queryRaw<{ id: string; verificationSessionId: string }[]>`
    SELECT id, "verificationSessionId" FROM public."IdentityCheck"
    WHERE "verificationSessionId" IS NOT NULL AND "redactedAt" IS NULL AND "isLive" = ${isLive()} AND (
      status = 'REFUNDED' OR status = 'VERIFIED' AND "expiresAt" < timezone('utc', now())
      OR status IN ('FAILED', 'OTHER_NAME', 'PAID') AND "updatedAt" < timezone('utc', now()) - make_interval(days => ${UNFINISHED_DAYS}::integer))
    ORDER BY "updatedAt" LIMIT 100`;
  let forgotten = 0;
  let problem: unknown;
  for (const check of old) {
    if (Date.now() > deadline) break;
    await forgetId(check).then(() => { forgotten += 1; }, (error: unknown) => { problem ??= error; });
  }
  if (problem) throw problem;
  return forgotten;
}
