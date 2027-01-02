import type { Prisma, prisma } from "@liber/db";
import { HOME_REJECTIONS, HOME_REVOCATIONS, isOurMistake, reasonText, wrongPaper, type HomeDocument } from "@liber/validators";
import { audit } from "../audit";
import { changedMeanwhile, decidedAlready, lockOwner, partsOf, stateOf } from "../admin/decided";
import { inTransaction, type Tx } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { homeName } from "../homes/facts";
import { checkedId } from "../identity/checked";
import { notify } from "../notify/notify";
import { personSelect } from "../people";
import { fittingBuyers } from "../search/matches";
import { watchHome } from "../search/saved-searches";
import { paperSelect, UNDECIDED } from "./paper";

type Reader = Pick<typeof prisma, "sellerProperty" | "verificationDocument">;

/** The papers a home is decided on: of each kind the newest for its present address that its seller has not replaced. */
export async function homePapers(client: Reader, { id, identityVersion }: { id: string; identityVersion: number }) {
  const papers = await client.verificationDocument.findMany({
    orderBy: [{ uploadedAt: "desc" }, { id: "desc" }], select: { ...paperSelect, ownershipEvidenceKind: true },
    where: { documentType: "OWNERSHIP", propertyId: id, propertyIdentityVersion: identityVersion, reviewStatus: { not: "WITHDRAWN" } },
  });
  const newest = (kind: HomeDocument) => papers.find(({ ownershipEvidenceKind }) => ownershipEvidenceKind === kind) ?? null;
  return { address: newest("PROPERTY_ADDRESS_PROOF"), photoId: newest("GOVERNMENT_ID") };
}
export type HomePapers = Awaited<ReturnType<typeof homePapers>>;

/** What still has to be there before anybody can decide. An ID that Stripe has checked takes the place of the photo ID. */
export const missingPapers = ({ address, photoId }: HomePapers, isIdChecked: boolean) => ({ address: isMissing(address), photoId: isMissing(photoId) && !isIdChecked });
const isMissing = (paper: HomePapers["address"]) => !paper || paper.fileRemovedAt !== null;

type Decidable = { identityVersion: number; ownershipVerificationStatus: string };
/** Everything the decision depends on. When the seller sends another paper or somebody decides, it is another state. */
export const homeState = (home: Decidable, { address, photoId }: HomePapers) =>
  stateOf(home.ownershipVerificationStatus, home.identityVersion, photoId?.id, address?.id, photoId?.reviewedAt, address?.reviewedAt);

type Claim = { addressFingerprint: string | null; id: string };
const claimOf = (client: Reader, { addressFingerprint, id }: Claim, status: "APPROVED" | "PENDING") => (addressFingerprint ? client.sellerProperty.findFirst({
  orderBy: { createdAt: "asc" }, select: { id: true, owner: { select: personSelect } },
  where: {
    addressFingerprint, archivedAt: null, id: { not: id }, ownershipVerificationStatus: status, ...(status === "PENDING" ? { owner: { status: "ACTIVE" } } : {}),
  },
}) : null);

/** The same address, verified already: usually on somebody else's account. Only one of them can be right, and the database takes no second one. */
export const verifiedTwin = async (client: Reader, home: Claim) => claimOf(client, home, "APPROVED");
/** Papers for the same address that wait for a decision too. */
export const waitingTwin = async (client: Reader, home: Claim) => claimOf(client, home, "PENDING");

/** Whoever makes a home the verified one for its address takes turns, so the second sees the first. */
export async function lockAddress(tx: Tx, fingerprint: string | null) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`home:${fingerprint}`}, 0)) IS NULL AS done`;
}

const homeRow = {
  addressFingerprint: true, addressLine1: true, addressLine2: true, archivedAt: true, authorityAttestedIdentityVersion: true, city: true, id: true,
  identityVersion: true, ownerUserId: true, ownershipVerificationStatus: true, propertyType: true,
} as const;

type Asked = { decision: "APPROVED" | "REJECTED"; words: string | null };

/** Holds the home still, and refuses when it is not the way the admin saw it. `done`: they decided exactly this before. */
async function lockForDecision(tx: Tx, actorId: string, { propertyId, seen }: { propertyId: string; seen: string }, asked: Asked) {
  // The account first, like its seller, who may be changing the address right now.
  await tx.$queryRaw`SELECT 1 FROM public."User" WHERE id = (SELECT "ownerUserId" FROM public."SellerProperty" WHERE id = ${propertyId}) FOR SHARE`;
  await tx.$queryRaw`SELECT 1 FROM public."SellerProperty" WHERE id = ${propertyId} FOR NO KEY UPDATE`;
  const home = await tx.sellerProperty.findUnique({ select: homeRow, where: { id: propertyId } });
  if (!home) throw notFound();
  const status = home.ownershipVerificationStatus;
  const owner = await lockOwner(tx, actorId, home.ownerUserId, { always: status === "APPROVED" });
  const papers = await homePapers(tx, home);
  const missing = missingPapers(papers, await checkedId(tx, home.ownerUserId) !== null);
  const known = { home, isComplete: !missing.address && !missing.photoId, name: homeName(home), owner, papers };
  const last = await tx.propertyVerificationDecision.findFirst({
    orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
    select: { addressEvidenceDocumentId: true, checklist: true, decision: true, governmentIdDocumentId: true, notes: true, reviewer: { select: personSelect } },
    where: { propertyId, propertyIdentityVersion: home.identityVersion },
  });
  // The last word on exactly these papers, as long as nothing has happened since.
  const isLast = last && last.governmentIdDocumentId === (papers.photoId?.id ?? null) && last.addressEvidenceDocumentId === (papers.address?.id ?? null)
    && status === (isOurMistake(reasonIn(last.checklist)) ? "PENDING" : last.decision);
  const latest = isLast ? last : null;
  if (latest?.reviewer?.id === actorId && latest.decision === asked.decision && latest.notes === asked.words) return { ...known, done: true };
  // An approval can always be taken back: brought back from the archive, the home would be verified again without a word.
  if (home.archivedAt && status !== "APPROVED") throw conflict("The seller has archived this home, so there is nothing to decide.");
  if (homeState(home, papers) !== seen) {
    if (!latest) throw changedMeanwhile();
    const what = latest.decision === "APPROVED" ? "approved this home" : partsOf(seen)[0] === "APPROVED" ? "took this approval back" : "rejected this home";
    throw decidedAlready(what, latest.reviewer, actorId);
  }
  if (status === "NOT_SUBMITTED") throw conflict("The seller hasn't sent this home for a review.");
  return { ...known, done: false };
}

/** Which of the ready-made reasons it was, as rejectHome() writes it down. */
export function reasonIn(checklist: unknown) {
  const reason = checklist && typeof checklist === "object" && "reason" in checklist ? checklist.reason : "";
  return typeof reason === "string" ? reason : "";
}

/**
 * The owner is who the seller says: a photo ID in the owner's name, or of somebody who decides for the owning company,
 * and a recent bill, tax statement or deed for this address in the same name. Whoever approves has checked exactly that.
 */
const CHECKED = { addressMatchesProperty: true, authorityConfirmed: true, identityMatchesOwner: true, ownerOrEntityMatches: true };

type Verified = { address?: { id: string } | null; checklist: Prisma.InputJsonObject; fits: number | undefined; photoId?: { id: string } | null };

/**
 * Makes a home the verified one for its address, and lets its seller invite. The caller holds the account and the home, has
 * locked the address and knows that it is right. `actorId` is null when nobody had to look (by-records.ts), `fits` how many
 * buyers it has counted before (fittingBuyers). Returns the decision.
 */
export async function verifyHome(
  tx: Tx, home: Parameters<typeof homeName>[0] & { id: string; identityVersion: number; ownerUserId: string }, { actorId, address, checklist, fits, photoId }: Verified & { actorId: string | null },
) {
  const now = new Date();
  const name = homeName(home);
  await tx.sellerProperty.update({ data: { ownershipVerificationStatus: "APPROVED", testApprovedVersion: null }, select: { id: true }, where: { id: home.id } });
  const { id: decisionId } = await tx.propertyVerificationDecision.create({
    data: {
      addressEvidenceDocumentId: address?.id, checklist, decision: "APPROVED", governmentIdDocumentId: photoId?.id, propertyId: home.id, propertyIdentityVersion: home.identityVersion,
      reviewedAt: now, reviewerUserId: actorId,
    },
    select: { id: true },
  });
  await openAccess(tx, home.ownerUserId, actorId, now);
  const watched = await watchHome(tx, { id: home.id, name, ownerId: home.ownerUserId });
  await notify(tx, "HOME_VERIFIED", home.ownerUserId, { decisionId, fits, home: name, propertyId: home.id, version: home.identityVersion, watched });
  return decisionId;
}

/**
 * With the first verified home a seller may see whole profiles and invite: there is nothing more to check about them. Not
 * when an admin has decided about the seller before. That decision stays, and asking again is for an admin too.
 */
async function openAccess(tx: Tx, userId: string, actorId: string | null, now: Date) {
  const access = await tx.sellerAccess.findUnique({ select: { reviewedAt: true, status: true }, where: { userId } });
  if (access?.reviewedAt) return;
  const open = { reason: null, reviewedAt: now, reviewedByUserId: actorId, status: "APPROVED" } as const;
  await tx.sellerAccess.upsert({ create: { ...open, userId }, select: { id: true }, update: open, where: { userId } });
  if (access?.status !== "APPROVED") await audit(tx, { action: "seller.opened", actorId, target: { id: userId, type: "user" } });
}

export async function approveHome(actorId: string, input: { propertyId: string; seen: string }) {
  const fits = await fittingBuyers(input.propertyId);
  return inTransaction(async (tx) => {
    const { done, home, isComplete, name, owner, papers: { address, photoId } } = await lockForDecision(tx, actorId, input, { decision: "APPROVED", words: null });
    if (done) return { name, owner };
    if (home.ownershipVerificationStatus === "APPROVED") throw conflict("This home is already verified.");
    if (!isComplete) throw conflict("A paper is missing.");
    if (home.authorityAttestedIdentityVersion !== home.identityVersion) throw conflict("The seller hasn't confirmed that this home is theirs to sell.");
    await lockAddress(tx, home.addressFingerprint);
    if (await verifiedTwin(tx, home)) throw conflict("There is a verified home at this address already. Take that approval back first if it was wrong.");

    await tx.verificationDocument.updateMany({
      data: { rejectionReason: null, reviewedAt: new Date(), reviewedByUserId: actorId, reviewStatus: "APPROVED" }, where: { id: { in: [photoId, address].flatMap((paper) => paper?.id ?? []) } },
    });
    const decision = await verifyHome(tx, home, { actorId, address, checklist: CHECKED, fits, photoId });
    await audit(tx, { action: "home.approved", actorId, details: { address: name, decision, version: home.identityVersion }, target: { id: home.id, type: "home" } });
    return { name, owner };
  });
}

/**
 * Says no, or takes an approval back. What the home was used for so far goes on hold until it is verified again. Only the
 * paper the reason is about has to be sent again. For a mistake of ours none has to: the home waits for a decision again.
 */
export async function rejectHome(actorId: string, { note, reason, ...input }: { note?: string; propertyId: string; reason: string; seen: string }) {
  const takenBack = partsOf(input.seen)[0] === "APPROVED";
  const words = reasonText(takenBack ? HOME_REVOCATIONS : HOME_REJECTIONS, reason, note);
  if (!words) throw changedMeanwhile(); // a reason for the other of the two decisions
  const again = takenBack && isOurMistake(reason);
  return inTransaction(async (tx) => {
    const { done, home, isComplete, name, owner, papers: { address, photoId } } = await lockForDecision(tx, actorId, input, { decision: "REJECTED", words });
    if (done) return { name, owner, takenBack };
    if (again && !isComplete) throw conflict("There are no papers to look at again. Choose another reason.");

    const now = new Date();
    const about = wrongPaper(reason);
    const papers = [photoId, address].flatMap((paper) => paper ?? []);
    const wrong = again ? [] : papers.filter(({ ownershipEvidenceKind }) => !about || ownershipEvidenceKind === about).map(({ id }) => id);
    await tx.verificationDocument.updateMany({
      data: { rejectionReason: words, reviewedAt: now, reviewedByUserId: actorId, reviewStatus: "REJECTED" }, where: { id: { in: wrong } },
    });
    await tx.verificationDocument.updateMany({ data: UNDECIDED, where: { id: { in: papers.map(({ id }) => id), notIn: wrong } } });
    await tx.sellerProperty.update({ data: { ownershipVerificationStatus: again ? "PENDING" : "REJECTED" }, select: { id: true }, where: { id: home.id } });
    const decision = await tx.propertyVerificationDecision.create({
      data: {
        addressEvidenceDocumentId: address?.id, checklist: { reason }, decision: "REJECTED", governmentIdDocumentId: photoId?.id, notes: words, propertyId: home.id,
        propertyIdentityVersion: home.identityVersion, reviewedAt: now, reviewerUserId: actorId,
      },
      select: { id: true },
    });
    await audit(tx, {
      action: takenBack ? "home.approval_ended" : "home.rejected", actorId, details: { address: name, again, decision: decision.id, reason: words, version: home.identityVersion },
      target: { id: home.id, type: "home" },
    });
    // The bell keeps only the newest of these lines: with another reason it still has to say that invites and chats wait.
    const wasVerified = takenBack || await tx.propertyVerificationDecision.count({
      where: { decision: "APPROVED", propertyId: home.id, propertyIdentityVersion: home.identityVersion },
    }) > 0;
    await notify(tx, wasVerified ? "HOME_UNVERIFIED" : "HOME_REJECTED", home.ownerUserId, { decisionId: decision.id, home: name, propertyId: home.id, reason: words });
    return { name, owner, takenBack };
  });
}
