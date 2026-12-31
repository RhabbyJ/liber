// What people send in for a review, for the database tests of this area.
import type { Prisma } from "@liber/db";
import { randomUUID } from "node:crypto";
import { vi } from "vitest";
import { profileWords } from "../../lib/admin-profile";
import { buyerFacts, buyerSelect } from "../buyers/facts";
import type { Tx } from "../core/db";
import { home, person, write } from "../test/database";
import { reportCase } from "./report-case";

const MINUTE = 60_000;
export const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MINUTE);

export const admin = (tx: Tx, name = "Avery Quinn") => person(tx, ["ADMIN"], name);

/** Somebody who has logged in at least once. */
export const beenHere = (tx: Tx, id: string) => tx.user.update({ data: { lastActiveAt: new Date() }, select: { id: true }, where: { id } });

/** Other people use the same database meanwhile. After this, first of all in a test that counts, it does not see them. */
export const alone = (tx: Tx) => tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`;

/** So that the admins of a test are the only ones: more people are admins of the database it runs on. The site takes these locks in the same order. */
export async function nobodyElse(tx: Tx) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('admins', 0)) IS NULL AS done`;
  await tx.$executeRaw`UPDATE public."User" SET roles = array_remove(roles, 'ADMIN'::public."UserRole") WHERE 'ADMIN' = ANY (roles)`;
}

/** Until vi.unstubAllEnvs(). */
export function testingOn() {
  vi.stubEnv("LIBER_PRODUCTION_TESTING_MODE", "enabled-until-launch");
}

type Paper = { ago?: number; status?: "APPROVED" | "PENDING" | "REJECTED" | "WITHDRAWN" };

/** A buyer's own paper. */
export async function buyerPaper(
  tx: Tx, { profileId, userId }: { profileId: string; userId: string },
  { ago = 0, status = "PENDING", type = "PRE_APPROVAL" }: Paper & { type?: "IDENTITY" | "PRE_APPROVAL" | "VERIFIED_FUNDS" } = {},
) {
  return add(tx, { buyerProfileId: profileId, documentType: type, reviewStatus: status, uploadedAt: minutesAgo(ago), userId });
}

export async function homePaper(
  tx: Tx, { homeId, sellerId, version = 1 }: { homeId: string; sellerId: string; version?: number },
  kind: "GOVERNMENT_ID" | "PROPERTY_ADDRESS_PROOF", { ago = 0, status = "PENDING" }: Paper = {},
) {
  return add(tx, {
    documentType: "OWNERSHIP", ownershipEvidenceKind: kind, propertyId: homeId, propertyIdentityVersion: version, reviewStatus: status, uploadedAt: minutesAgo(ago), userId: sellerId,
  });
}

async function add(tx: Tx, data: Omit<Prisma.VerificationDocumentUncheckedCreateInput, "storagePath">) {
  const { id } = await tx.verificationDocument.create({
    data: { isRendered: true, mimeType: "application/pdf", storagePath: `${data.userId}/${randomUUID()}.pdf`, uploadedByUserId: data.userId, ...data }, select: { id: true },
  });
  return id;
}

/** A home that was sent for review with both papers, `ago` minutes ago. */
export async function sentHome(tx: Tx, sellerId: string, { ago = 0, ...facts }: { ago?: number } & Record<string, unknown> = {}) {
  const homeId = await home(tx, sellerId, facts);
  await tx.sellerProperty.update({ data: { authorityAttestedAt: minutesAgo(ago), ownershipVerificationStatus: "PENDING" }, where: { id: homeId } });
  const idPaper = await homePaper(tx, { homeId, sellerId }, "GOVERNMENT_ID", { ago });
  const addressPaper = await homePaper(tx, { homeId, sellerId }, "PROPERTY_ADDRESS_PROOF", { ago });
  return { addressPaper, homeId, idPaper };
}

/** The buyer reports a line the seller wrote. The database keeps the evidence. */
export async function reportedMessage(
  tx: Tx, { buyerId, conversationId, sellerId }: { buyerId: string; conversationId: string; sellerId: string },
  { ago = 0, body = "Pay me outside of LiberDoor", category = "FRAUD_OR_SCAM" }: { ago?: number; body?: string; category?: string } = {},
) {
  const { id: messageId } = await write(tx, conversationId, sellerId, body);
  const [{ id }] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO public."MessageReport" ("reporterUserId", "reportedUserId", "conversationId", "messageId", category, "evidenceBodySnapshot", "evidenceContext", "createdAt", "updatedAt")
    VALUES (${buyerId}::uuid, ${sellerId}::uuid, ${conversationId}::uuid, ${messageId}::uuid, ${category}::public."MessageReportCategory", 'x', '[]', ${minutesAgo(ago)}, now()) RETURNING id::text`;
  return { messageId, reportId: id };
}

/** The seller reports the buyer's page, and what it says at the moment is kept, as in reportBuyer(). */
export async function reportedPage(
  tx: Tx, { profileId, sellerId }: { profileId: string; sellerId: string },
  { ago = 0, category = "SPAM", details = null }: { ago?: number; category?: Prisma.MessageReportCreateInput["category"]; details?: string | null } = {},
) {
  const { userId, ...profile } = await tx.buyerProfile.findUniqueOrThrow({ select: { ...buyerSelect, userId: true }, where: { id: profileId } });
  const { id } = await tx.messageReport.create({
    data: {
      buyerProfileId: profileId, category, createdAt: minutesAgo(ago), details, evidenceContext: profileWords(buyerFacts(profile)), reportedUserId: userId, reporterUserId: sellerId,
    },
    select: { id: true },
  });
  return id;
}

/** A report as this admin has it open. */
export async function openReport(id: string, adminId: string) {
  const found = await reportCase(id, adminId);
  if (!found) throw new Error("This admin can't open the report");
  return found;
}

/** What stands in a person's bell, oldest first. Of several lines about one thing only the newest stays, as long as nobody has read them. */
export async function told(tx: Tx, userId: string) {
  return tx.notification.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { body: true, href: true, title: true, type: true }, where: { userId } });
}

/** What the audit log says about a thing, oldest first. */
export async function logged(tx: Tx, targetId: string) {
  return tx.adminAuditLog.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { action: true, actorUserId: true, metadata: true }, where: { targetId } });
}
