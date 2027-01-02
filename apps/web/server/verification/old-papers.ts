import type { Prisma } from "@liber/db";
import type { Tx } from "../core/db";
import { eachDue } from "../jobs/job";
import { removePapers } from "../uploads/documents";
import { throwAway } from "../uploads/session";

/** So long a paper is kept after it has stopped counting, in case somebody asks about the decision. */
export const KEPT_DAYS = 30;

type Paper = { homeId: string | null; id: string; storagePath: string; userId: string };

/**
 * Deletes the files of papers that nobody needs any more: at once when their owner took them back or sent another one, and a month after
 * they were refused, their badge ended, or their home got another address or was put away. So does one that was never sent for a review, or
 * that only came along with a refused one, when nothing has happened for a month. What was decided stays, and who did it.
 */
export const removeOldPapers = (deadline: number) => eachDue(deadline, (tx, skip) => tx.$queryRaw<Paper[]>`
  WITH at AS (SELECT timezone('utc', now()) - make_interval(days => ${KEPT_DAYS}::integer) AS day)
  SELECT paper.id, paper."storagePath", paper."userId"::text AS "userId", paper."propertyId" AS "homeId"
  FROM public."VerificationDocument" paper CROSS JOIN at LEFT JOIN public."SellerProperty" home ON home.id = paper."propertyId"
  WHERE paper."fileRemovedAt" IS NULL AND paper.id <> ALL (${skip}::text[]) AND (
    paper."reviewStatus" = 'WITHDRAWN'
    OR paper."reviewStatus" = 'REJECTED' AND paper."reviewedAt" < at.day
    OR paper."reviewStatus" = 'APPROVED' AND paper."buyerProfileId" IS NOT NULL AND paper."reviewedAt" < at.day AND NOT EXISTS (
      SELECT 1 FROM public."BuyerBadge" badge WHERE badge."evidenceDocumentId" = paper.id AND (badge.status = 'ACTIVE' OR coalesce(badge."endedAt", badge."expiresAt", at.day) >= at.day))
    OR home."archivedAt" < at.day
    OR paper."reviewStatus" IN ('APPROVED', 'PENDING') AND home."identityVersion" > paper."propertyIdentityVersion" AND home."changedAt" < at.day
    OR paper."reviewStatus" = 'PENDING' AND home."ownershipVerificationStatus" <> 'PENDING' AND paper."uploadedAt" < at.day AND NOT EXISTS (
      SELECT 1 FROM public."PropertyVerificationDecision" said WHERE said."propertyId" = home.id AND said."reviewedAt" >= at.day))
  ORDER BY paper."uploadedAt" LIMIT 1 FOR NO KEY UPDATE OF paper SKIP LOCKED`, removeFile);

async function removeFile(tx: Tx, { homeId, id, storagePath, userId }: Paper) {
  // Nobody has decided on it, and the home was put away: as if it had never been sent.
  if (homeId && await removePapers(tx, { id })) {
    await tx.sellerProperty.updateMany({ data: { ownershipVerificationStatus: "NOT_SUBMITTED" }, where: { archivedAt: { not: null }, id: homeId, ownershipVerificationStatus: "PENDING" } });
    return;
  }
  await throwAway(tx, [{ id, ownerUserId: userId, propertyId: homeId, propertyIdentityVersion: null, purpose: "PROPERTY_OWNERSHIP", storagePath }]);
  // People name their files after themselves.
  await tx.verificationDocument.update({ data: GONE(), select: { id: true }, where: { id } });
}

const GONE = () => ({ fileRemovedAt: new Date(), fileSha256: null, originalFilename: null }) satisfies Prisma.VerificationDocumentUpdateInput;
