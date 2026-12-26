import { prisma } from "@liber/db";
import { ruleFor, type FileRule, type StartUpload, type UploadPurpose } from "@liber/validators";
import type { Uploaded } from "../../lib/direct-upload";
import { hasRole, type SessionUser } from "../authz";
import { conflict, notFound } from "../core/errors";
import { limit, type Limit } from "../core/limit";
import { findHome, requireSellerWrites } from "../homes/lock";
import { requireConfidentialDocumentAccess } from "../verification/document-access";
import { refuseWhenConfirmed, refuseWhenFull, savedPhoto, savedPhotoSelect, uploaded } from "./result";
import { arrivalPathOf, storagePathOf, uploadGone, type Session } from "./session";
import { BUCKETS, uploadAddress } from "./storage";

const OPEN_MS = 60 * 60_000;
/** New files an hour. Enough for the photos of several homes, and for trying again. */
const LIMITS: Record<FileRule, Limit> = {
  document: { max: 40, name: "upload-document", per: 3_600 },
  photo: { max: 300, name: "upload-photo", per: 3_600 },
};

/**
 * Opens an upload, or looks up one that is open already: a browser that lost the answer simply asks again. Answers
 * where to send the file (null when it is there and only needs checking), or what came of it when it is finished.
 */
export async function startUpload(user: SessionUser, file: StartUpload): Promise<{ done: Uploaded } | { url: string | null }> {
  if (ruleFor(file.purpose) === "document") requireConfidentialDocumentAccess();
  const known = await prisma.uploadSession.findUnique({ where: { id: file.id } });
  const photo = !known && file.purpose.kind === "PHOTO" ? await storedPhoto(user, file.id, file.purpose) : null;
  if (photo) return { done: { photo } };
  const session = known ?? await open(user, file);
  if (session.ownerUserId !== user.id) throw uploadGone();
  if (session.status === "FINALIZED") return { done: await uploaded(prisma, session) };
  if (session.status !== "PENDING" || session.expiresAt.getTime() <= Date.now()) throw uploadGone();
  return { url: await uploadAddress(session.bucket, arrivalPathOf(session)) };
}

/** The same photo has the same id, and its upload is forgotten after two days. */
async function storedPhoto(user: SessionUser, id: string, { homeId, version }: { homeId: string; version: number }) {
  const photo = await prisma.propertyImage.findUnique({ select: { ...savedPhotoSelect, property: { select: { ownerUserId: true } }, propertyId: true, propertyIdentityVersion: true }, where: { id } });
  if (!photo) return null;
  const { property, propertyId, propertyIdentityVersion, ...saved } = photo;
  // Deleted, or of another address: as a new one it can be added all the same.
  if (property.ownerUserId !== user.id || propertyId !== homeId || propertyIdentityVersion !== version) throw uploadGone();
  return savedPhoto(saved);
}

async function open(user: SessionUser, { id, name, purpose, size, type }: StartUpload) {
  const rule = ruleFor(purpose);
  await limit(LIMITS[rule], user.id);
  const subject = await subjectOf(user, purpose);
  await prisma.uploadSession.createMany({
    data: {
      bucket: BUCKETS[rule], expectedMimeType: type, expectedSizeBytes: size, expiresAt: new Date(Date.now() + OPEN_MS), id,
      // What people call their photos is nobody's business. A reviewer sees the name of a document.
      originalFilename: rule === "photo" ? "photo" : tidyName(name),
      ownerUserId: user.id, storagePath: storagePathOf(subject.propertyId ?? user.id, id, rule === "photo"), ...subject,
    },
    skipDuplicates: true,
  });
  return prisma.uploadSession.findUniqueOrThrow({ where: { id } });
}

type Subject = Pick<Session, "purpose"> & Partial<Pick<Session, "buyerProfileId" | "documentType" | "ownershipEvidenceKind" | "propertyId" | "propertyIdentityVersion">>;

/** What the file will belong to, when this person may add it there. */
async function subjectOf(user: SessionUser, purpose: UploadPurpose): Promise<Subject> {
  if (!("homeId" in purpose)) {
    if (!hasRole(user, "BUYER")) throw notFound();
    if (!user.buyerProfile) throw conflict("Start your buyer profile first. Your documents belong to it.");
    return { buyerProfileId: user.buyerProfile.id, documentType: purpose.kind, purpose: "BUYER_VERIFICATION" };
  }
  requireSellerWrites(user);
  const home = await findHome(prisma, user.id, purpose.homeId, purpose.version);
  const about = { propertyId: home.id, propertyIdentityVersion: home.identityVersion };
  if (purpose.kind === "OWNERSHIP") {
    refuseWhenConfirmed(home);
    return { ...about, documentType: "OWNERSHIP", ownershipEvidenceKind: purpose.evidence, purpose: "PROPERTY_OWNERSHIP" };
  }
  refuseWhenFull(await prisma.propertyImage.count({ where: about }));
  return { ...about, purpose: "PROPERTY_IMAGE" };
}

/** "C:\fakepath\Bill  March.pdf" is "Bill March.pdf". */
function tidyName(name: string) {
  const own = name.split(/[\\/]/).at(-1)!.replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim() || "document";
  const [, stem, ending] = /^(.*?)(\.[^.]{1,8})?$/.exec(own)!;
  return `${[...stem!].slice(0, 120).join("")}${ending ?? ""}`;
}
