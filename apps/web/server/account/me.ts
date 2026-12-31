import { prisma } from "@liber/db";
import { inTransaction } from "../core/db";
import { conflict } from "../core/errors";
import { isLive } from "../payments/stripe";
import { browserAuth } from "./door";

/** Papers with this name on them were checked or wait for it. Changing it now would turn them into somebody else's. */
export const isOnPapers = async (userId: string, client: Pick<typeof prisma, "verificationDocument"> = prisma) =>
  Boolean(await client.verificationDocument.findFirst({ select: { id: true }, where: { reviewStatus: { in: ["APPROVED", "PENDING"] }, userId } }));

/** The same, or it is the name on the photo ID that Stripe has checked. */
export const isNameChecked = async (userId: string, client: Pick<typeof prisma, "identityCheck" | "verificationDocument"> = prisma) =>
  await isOnPapers(userId, client) || Boolean(await client.identityCheck.findFirst({ select: { id: true }, where: { isLive: isLive(), status: "VERIFIED", userId } }));

export const changeMyName = (userId: string, name: string) => inTransaction(async (tx) => {
  // An ID check holds the account as well. Otherwise another name could still arrive the moment after an ID was found to match.
  await tx.$queryRaw`SELECT 1 FROM public."User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
  if (await isNameChecked(userId, tx)) throw conflict("Your name is on your ID or on papers you sent us, so only we can change it.");
  await tx.user.update({ data: { name }, select: { id: true }, where: { id: userId } });
});

/** Is this account open on another device or in another browser? */
export async function isOpenElsewhere(userId: string) {
  const { data } = await (await browserAuth()).getClaims();
  const [other] = await prisma.$queryRaw<unknown[]>`
    SELECT 1 FROM auth.sessions WHERE user_id = ${userId}::uuid AND id::text <> ${data?.claims.session_id ?? ""} AND (not_after IS NULL OR not_after > now()) LIMIT 1`;
  return other !== undefined;
}
