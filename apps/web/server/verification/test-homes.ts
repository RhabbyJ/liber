import { prisma } from "@liber/db";
import { audit } from "../audit";
import { inTransaction } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { homeName } from "../homes/facts";
import { watchHome } from "../search/saved-searches";
import { testingMode } from "../testing-mode";

/**
 * While only the team uses LiberDoor, a home can be opened for invites without anybody checking who owns it. It counts for
 * the present address only, is called a test home everywhere, and never becomes a verification.
 */
export async function approveTestHome(actorId: string, propertyId: string) {
  if (!testingMode()) throw notFound();
  return inTransaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM public."SellerProperty" WHERE id = ${propertyId} FOR NO KEY UPDATE`;
    const home = await tx.sellerProperty.findUnique({ where: { id: propertyId } });
    if (!home) throw notFound();
    if (home.archivedAt) throw conflict("This home is archived.");
    if (home.ownershipVerificationStatus === "APPROVED") throw conflict("This home is verified already.");
    if (home.testApprovedVersion === home.identityVersion) return { name: homeName(home) };
    // The one thing the database asks for besides an approval, see app_private.ready_homes.
    if (home.authorityAttestedIdentityVersion !== home.identityVersion) throw conflict("The seller has to confirm first that this home is theirs to sell.");
    await tx.sellerProperty.update({ data: { testApprovedVersion: home.identityVersion }, select: { id: true }, where: { id: home.id } });
    await watchHome(tx, { id: home.id, name: homeName(home), ownerId: home.ownerUserId });
    await audit(tx, { action: "home.test_approved", actorId, details: { address: homeName(home), version: home.identityVersion }, target: { id: home.id, type: "home" } });
    return { name: homeName(home) };
  });
}

/** Its invites and chats go on hold until the home is really verified. */
export async function endTestHome(actorId: string, propertyId: string) {
  return inTransaction(async (tx) => {
    const { count } = await tx.sellerProperty.updateMany({ data: { testApprovedVersion: null }, where: { id: propertyId, testApprovedVersion: { not: null } } });
    const home = await tx.sellerProperty.findUnique({ where: { id: propertyId } });
    if (!home) throw notFound();
    if (count) await audit(tx, { action: "home.test_ended", actorId, details: { address: homeName(home) }, target: { id: propertyId, type: "home" } });
    return { name: homeName(home) };
  });
}

/**
 * Once testing mode is off, what it gave away ends by itself: test homes, test badges, and sellers nobody has approved (an
 * approval has a date, theirs has none). Nobody is told; their pages say what is missing, as to anybody new. What rests on
 * it goes on hold and stays readable. The clock asks every minute, and whatever is in use right now has its turn then.
 * The admins that testing mode made are a person's decision: keepOnlyMe() in server/admin/accounts.ts.
 */
export async function clearTestApprovals(): Promise<Record<string, number>> {
  if (testingMode()) return {};
  const [{ found }] = await prisma.$queryRaw<[{ found: boolean }]>`
    SELECT EXISTS (SELECT 1 FROM public."SellerProperty" WHERE "testApprovedVersion" IS NOT NULL)
      OR EXISTS (SELECT 1 FROM public."BuyerBadge" WHERE "isTest" AND status = 'ACTIVE')
      OR EXISTS (SELECT 1 FROM public."SellerAccess" WHERE status = 'APPROVED' AND "reviewedAt" IS NULL) AS found`;
  if (!found) return {};
  return inTransaction(async (tx) => {
    const homes = await tx.$executeRaw`
      UPDATE public."SellerProperty" SET "testApprovedVersion" = NULL, "updatedAt" = timezone('utc', now())
      WHERE id IN (SELECT id FROM public."SellerProperty" WHERE "testApprovedVersion" IS NOT NULL FOR NO KEY UPDATE SKIP LOCKED)`;
    const badges = await tx.$executeRaw`
      UPDATE public."BuyerBadge" SET status = 'REVOKED', "endedAt" = timezone('utc', now()), "endedReason" = 'It was only for testing.', "updatedAt" = timezone('utc', now())
      WHERE id IN (SELECT id FROM public."BuyerBadge" WHERE "isTest" AND status = 'ACTIVE' FOR NO KEY UPDATE SKIP LOCKED)`;
    const sellers = await tx.$executeRaw`
      UPDATE public."SellerAccess" SET status = 'PENDING', "updatedAt" = timezone('utc', now())
      WHERE id IN (SELECT id FROM public."SellerAccess" WHERE status = 'APPROVED' AND "reviewedAt" IS NULL FOR NO KEY UPDATE SKIP LOCKED)`;
    if (homes + badges + sellers) await audit(tx, { action: "testing_mode.cleared", actorId: null, details: { badges, homes, sellers }, target: { id: "testing", type: "system" } });
    return { badges, homes, sellers };
  });
}
