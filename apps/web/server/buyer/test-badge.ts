import { inTransaction } from "../core/db";
import { conflict, invalid, notFound } from "../core/errors";
import { testingMode } from "../testing-mode";

const HOURS = 24;

/**
 * While only the team uses LiberDoor, a buyer can try what comes after a pre-approval without a letter. Nothing was checked,
 * so the badge is marked as a test wherever it is shown, and ends after a day.
 */
export function giveTestPreApproval(userId: string) {
  if (!testingMode()) throw notFound();
  return inTransaction(async (tx) => {
    const [profile] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public."BuyerProfile" WHERE "userId" = ${userId}::uuid FOR NO KEY UPDATE`;
    if (!profile) throw invalid("Fill in your profile first.");
    const now = new Date();
    const current = await tx.buyerBadge.findFirst({
      select: { expiresAt: true, id: true, isTest: true }, where: { badgeType: "PRE_APPROVED", buyerProfileId: profile.id, status: "ACTIVE" },
    });
    if (current && (!current.expiresAt || current.expiresAt > now)) {
      if (current.isTest) return;
      throw conflict("You're already pre-approved.");
    }
    if (current) await tx.buyerBadge.update({ data: { endedAt: now, status: "EXPIRED" }, select: { id: true }, where: { id: current.id } });
    await tx.buyerBadge.create({
      data: {
        badgeType: "PRE_APPROVED", buyerProfileId: profile.id, expiresAt: new Date(now.getTime() + HOURS * 3_600_000), grantedAt: now, grantedByUserId: userId,
        isTest: true, issuedAt: now, source: "Testing mode",
      },
      select: { id: true },
    });
  });
}
