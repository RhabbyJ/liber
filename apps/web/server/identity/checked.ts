import type { Tx } from "../core/db";
import { isLive } from "../payments/stripe";

/** The ID that Stripe has checked for this account: the name on it, and where to ask for the rest, until that was deleted. Null while there is none. */
export async function checkedId(client: Pick<Tx, "identityCheck">, userId: string) {
  const check = await client.identityCheck.findFirst({
    orderBy: { verifiedAt: "desc" }, select: { nameOnId: true, redactedAt: true, verificationSessionId: true, verifiedAt: true }, where: { isLive: isLive(), status: "VERIFIED", userId },
  });
  return check && { at: check.verifiedAt!, name: check.nameOnId!, sessionId: check.redactedAt ? null : check.verificationSessionId };
}

/** Whether others may read "ID verified" beside them. It runs out like the badge of a buyer. */
export const showsId = async (client: Pick<Tx, "identityCheck">, userId: string) =>
  await client.identityCheck.count({ take: 1, where: { expiresAt: { gt: new Date() }, isLive: isLive(), status: "VERIFIED", userId } }) > 0;
