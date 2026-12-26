import { prisma } from "@liber/db";
import { browserAuth } from "./door";

/** Papers with this name on them were checked or wait for it. Changing it now would turn them into somebody else's. */
export async function isNameChecked(userId: string) {
  return Boolean(await prisma.verificationDocument.findFirst({ select: { id: true }, where: { reviewStatus: { in: ["APPROVED", "PENDING"] }, userId } }));
}

/** Is this account open on another device or in another browser? */
export async function isOpenElsewhere(userId: string) {
  const { data } = await (await browserAuth()).getClaims();
  const [other] = await prisma.$queryRaw<unknown[]>`
    SELECT 1 FROM auth.sessions WHERE user_id = ${userId}::uuid AND id::text <> ${data?.claims.session_id ?? ""} AND (not_after IS NULL OR not_after > now()) LIMIT 1`;
  return other !== undefined;
}
