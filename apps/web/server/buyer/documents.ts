import { inTransaction } from "../core/db";
import { conflict, notFound } from "../core/errors";

/**
 * Takes back one of the person's own documents. The database ends the badge that rests on it in the same step.
 * `reviewed` is what the page showed: whoever takes back an unread letter must not lose a badge that came a moment ago.
 */
export function withdrawDocument(userId: string, documentId: string, reviewed: boolean) {
  return inTransaction(async (tx) => {
    // Before the paper, like whoever ends its badge.
    await tx.$queryRaw`SELECT 1 FROM public."BuyerProfile" WHERE "userId" = ${userId}::uuid FOR NO KEY UPDATE`;
    const [document] = await tx.$queryRaw<{ status: "APPROVED" | "PENDING" | "REJECTED" | "WITHDRAWN" }[]>`
      SELECT document."reviewStatus"::text AS status FROM public."VerificationDocument" document
      JOIN public."BuyerProfile" profile ON profile.id = document."buyerProfileId" AND profile."userId" = ${userId}::uuid
      WHERE document.id = ${documentId} AND document."userId" = ${userId}::uuid AND document."propertyId" IS NULL
      FOR NO KEY UPDATE OF document`;
    if (!document) throw notFound();
    if (document.status === "WITHDRAWN") return;
    if (document.status === "REJECTED") throw conflict("This document was just turned down. The reason is on this page.");
    if (document.status === "APPROVED" && !reviewed) throw conflict("This document was just approved, and sellers see your badge now. Withdraw it again if you still want to.");
    await tx.verificationDocument.update({ data: { reviewedAt: new Date(), reviewedByUserId: null, reviewStatus: "WITHDRAWN" }, select: { id: true }, where: { id: documentId } });
  });
}
