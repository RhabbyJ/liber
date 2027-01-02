import { prisma, type Prisma } from "@liber/db";
import { randomUUID } from "node:crypto";
import type { SessionUser } from "../authz";
import { inTransaction, type Tx } from "../core/db";
import { reportError } from "../core/report";
import { conflict, invalid, notFound } from "../core/errors";
import { checkedId } from "../identity/checked";
import { hasStripe } from "../payments/stripe";
import { testingMode } from "../testing-mode";
import { addDocument, removePapers } from "../uploads/documents";
import { refuseWhenConfirmed } from "../uploads/result";
import { storagePathOf } from "../uploads/session";
import { copyFile } from "../uploads/storage";
import { fillOwner, verifyByRecords } from "../verification/by-records";
import { homePapers, type HomePapers } from "../verification/homes";
import { approveTestHome } from "../verification/test-homes";
import { homeName } from "./facts";
import { findHome, lockHome, requireSellerWrites } from "./lock";

type Target = { homeId: string; version: number };

/** Which words the seller agreed to. Change it together with them (components/homes/ownership.tsx). */
const STATEMENT = "2026-12: I own this home, or I may sell it for its owner";

/** The papers that still have to be sent: the ones that are missing or were deleted since, and the ones that were refused. An ID that Stripe has checked needs no photo. */
export function papersToSend({ address, photoId }: HomePapers, isIdChecked: boolean) {
  const needed = (paper: { fileRemovedAt: Date | null; reviewStatus: string } | null) => !paper || paper.reviewStatus === "REJECTED" || paper.fileRemovedAt !== null;
  return { address: needed(address), photoId: !isIdChecked && needed(photoId) };
}

const NO_WORD = "Confirm that you own this home or may sell it.";
const NO_ADDRESS = "Add the address first. It has to be on the paper.";

/**
 * The way without papers: the seller's word, their checked ID and what the county has on file. `ID`: theirs is not checked yet, and
 * as soon as it is this goes on by itself. `PAPER`: that does not settle it, so an admin has to see a paper.
 */
export async function verifyOwnHome(user: SessionUser, { homeId, statement, version }: Target & { statement?: "yes" }): Promise<"ID" | "PAPER" | "VERIFIED"> {
  requireSellerWrites(user);
  if (!hasStripe()) throw notFound();
  await inTransaction(async (tx) => {
    const home = await lockHome(tx, user.id, homeId, version);
    if (home.ownershipVerificationStatus === "APPROVED") return; // pressed twice
    if (!home.addressFingerprint) throw invalid(NO_ADDRESS);
    if (!statement) throw invalid(NO_WORD, { statement: NO_WORD });
    await tx.sellerProperty.update({ data: wordOf(user, version), select: { id: true }, where: { id: homeId } });
  });
  if (!await checkedId(prisma, user.id)) return "ID";
  if (await verifyByRecords(homeId)) return "VERIFIED";
  return (await findHome(prisma, user.id, homeId, version)).ownershipVerificationStatus === "APPROVED" ? "VERIFIED" : "PAPER";
}

/** Asks for the check: the address, the papers and the seller's word are enough. Everything that is missing is said at once. True when it is verified already. */
export async function sendForReview(user: SessionUser, { homeId, statement, version }: Target & { statement?: "yes" }) {
  requireSellerWrites(user);
  const isIdChecked = await checkedId(prisma, user.id) !== null;
  const sent = await inTransaction(async (tx) => {
    const home = await lockHome(tx, user.id, homeId, version);
    refuseWhenConfirmed(home);
    if (home.ownershipVerificationStatus === "PENDING") return null; // sent twice
    const { address, photoId } = papersToSend(await homePapers(tx, home), isIdChecked);
    const missing = !home.addressFingerprint ? NO_ADDRESS
      : address && photoId ? "Add both papers first." : photoId ? "Add your photo ID first." : address ? "Add a tax bill or deed first." : "";
    const word = statement ? "" : NO_WORD;
    if (missing || word) throw invalid(missing || word, word ? { statement: word } : undefined);
    await tx.sellerProperty.update({ data: { ...wordOf(user, version), ownershipVerificationStatus: "PENDING" }, select: { id: true }, where: { id: homeId } });
    return home;
  });
  if (!sent) return false;
  await fillOwner(sent).catch((error: unknown) => reportError("The owner on record could not be saved.", error)); // for whoever looks at the papers
  return verifyByRecords(homeId);
}

const wordOf = (user: SessionUser, version: number) =>
  ({ attestationVersion: STATEMENT, authorityAttestedAt: new Date(), authorityAttestedByUserId: user.id, authorityAttestedIdentityVersion: version });

/** Takes back a paper that was not sent for review yet. Its file goes too. */
export async function removePaper(user: SessionUser, { documentId, homeId, version }: Target & { documentId: string }) {
  requireSellerWrites(user);
  await inTransaction(async (tx) => {
    const home = await lockHome(tx, user.id, homeId, version);
    refuseWhenConfirmed(home);
    if (home.ownershipVerificationStatus === "PENDING") throw conflict("Your papers are being reviewed. You can replace one, but not remove it.");
    const paper = { id: documentId, propertyId: homeId, propertyIdentityVersion: version };
    // Gone already: the answer to an earlier request got lost.
    if (!await removePapers(tx, paper) && await tx.verificationDocument.count({ where: paper })) throw conflict("This paper belongs to a review, so it can't be removed.");
  });
}

/** An ID this seller sent for another home, or for this one at its former address, and nobody refused. */
export async function knownPhotoId(sellerId: string, { homeId, version }: Target) {
  const paper = await prisma.verificationDocument.findFirst({
    include: { property: { select: { addressLine1: true, addressLine2: true, city: true, propertyType: true } } }, orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
    where: {
      documentType: "OWNERSHIP", fileRemovedAt: null, NOT: { propertyId: homeId, propertyIdentityVersion: version }, ownershipEvidenceKind: "GOVERNMENT_ID",
      property: { ownerUserId: sellerId }, reviewStatus: { in: ["APPROVED", "PENDING"] }, userId: sellerId,
    },
  });
  return paper && { home: paper.propertyId === homeId ? "the former address" : homeName(paper.property!), paper };
}

/** Sends that ID for this home too. It becomes a paper of its own: every home is checked by itself. */
export async function reusePhotoId(user: SessionUser, target: Target) {
  requireSellerWrites(user);
  refuseWhenConfirmed(await findHome(prisma, user.id, target.homeId, target.version));
  const known = await knownPhotoId(user.id, target);
  if (!known || !await copyPhotoId(user, target, known.paper)) throw notFound("Your other ID is no longer there. Upload it again.");
}

/** After a change of address: an ID somebody has looked at already stays with the former one, and the home gets a copy. Without one it is only uploaded again. */
export async function keepPhotoId(user: SessionUser, target: Target, paperId: string) {
  try {
    const paper = await prisma.verificationDocument.findUniqueOrThrow({ where: { id: paperId } });
    if (paper.propertyIdentityVersion !== target.version) await copyPhotoId(user, target, paper);
  } catch {
    // The address is changed, and the page asks for the ID.
  }
}

async function copyPhotoId(user: SessionUser, { homeId, version }: Target, { fileSha256, fileSizeBytes, isRendered, mimeType, originalFilename, storageBucket, storagePath: from }: Prisma.VerificationDocumentGetPayload<object>) {
  const id = randomUUID();
  // An upload like any other, so a copy that never counts is cleaned away (jobs.ts).
  const upload = await prisma.uploadSession.create({
    data: {
      bucket: storageBucket, documentType: "OWNERSHIP", expectedMimeType: mimeType ?? "", expectedSizeBytes: fileSizeBytes || 1, expiresAt: new Date(), id, originalFilename: originalFilename ?? "Photo ID",
      ownerUserId: user.id, ownershipEvidenceKind: "GOVERNMENT_ID", propertyId: homeId, propertyIdentityVersion: version, purpose: "PROPERTY_OWNERSHIP", storagePath: storagePathOf(homeId, id, false),
    },
  });
  if (!await copyFile(storageBucket, from, upload.storagePath)) return false;
  await addDocument(upload, { fileSha256, fileSizeBytes, isRendered, mimeType });
  return true;
}

/** While only the team uses LiberDoor: opens one's own home for invites without papers. It is called a test home everywhere. */
export async function testOwnHome(user: SessionUser, { homeId, version }: Target) {
  requireSellerWrites(user);
  if (!testingMode()) throw notFound();
  const open = await inTransaction(async (tx: Tx) => {
    const home = await lockHome(tx, user.id, homeId, version);
    if (home.authorityAttestedIdentityVersion !== version) await tx.sellerProperty.update({ data: wordOf(user, version), select: { id: true }, where: { id: homeId } });
    return home.testApprovedVersion === version;
  });
  if (!open) await approveTestHome(user.id, homeId);
}
