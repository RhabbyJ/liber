import type { prisma, Prisma } from "@liber/db";
import { BADGE_ENDINGS, BADGES, BUYER_DOCUMENTS, DOCUMENT_REJECTIONS, isOurMistake, labelOf, reasonText, type Badge, type BuyerDocument } from "@liber/validators";
import { wordsOf } from "../../components/verification/words";
import { isCovered, lastDay, longestDay } from "../../lib/badge-review";
import { dayKey } from "../../lib/format";
import { audit } from "../audit";
import { changedMeanwhile, decidedAlready, lockOwner, partsOf, stateOf } from "../admin/decided";
import { inTransaction, type Tx } from "../core/db";
import { conflict, invalid, notFound } from "../core/errors";
import { numberOf } from "../homes/facts";
import { notify } from "../notify/notify";
import { personSelect } from "../people";
import { requireConfidentialDocumentAccess } from "./document-access";
import { UNDECIDED } from "./paper";

const REPLACED = "Replaced by a newer document.";
const OTHER_WORDS = "What it covers was changed.";

export const documentRule = (type: string) => BUYER_DOCUMENTS.find(({ value }) => value === type);
/** A paper about money is enough for homes up to some price; a photo ID is not about that. */
export const isAboutMoney = ({ badge }: { badge: Badge }) => badge !== "VERIFIED_IDENTITY";
/** The badge's own row where its buyer sees all of them. */
export const badgeHref = (badge: Badge) => `/buyer/badges#${wordsOf(badge).anchor}`;

const activeBadge = <T extends { status: string }>({ badgeEvidence }: { badgeEvidence: T[] }) => badgeEvidence.find(({ status }) => status === "ACTIVE");
/** Everything a decision about a buyer's paper depends on. */
export const documentState = (document: { badgeEvidence: { id: string; status: string }[]; reviewedAt: Date | null; reviewStatus: string }) =>
  stateOf(document.reviewStatus, activeBadge(document)?.id, document.reviewedAt);
/** Whether the paper had an active badge when an admin looked at it. */
const sawBadge = (seen: string) => ![undefined, "-"].includes(partsOf(seen)[1]);

/** A paper counts from the day it was approved for the first time, also when its badge was ended and given again since. */
export const approvedOn = ({ badgeEvidence }: { badgeEvidence: { createdAt: Date }[] }, now: Date) =>
  dayKey(badgeEvidence.reduce((first, { createdAt }) => (createdAt < first ? createdAt : first), now));

const documentSelect = {
  badgeEvidence: { select: { coversBudget: true, createdAt: true, endedBy: { select: personSelect }, endedReason: true, expiresAt: true, id: true, status: true } }, buyerProfileId: true,
  documentType: true, id: true, rejectionReason: true, reviewedAt: true, reviewedBy: { select: personSelect }, reviewStatus: true, uploadedAt: true, userId: true,
} as const satisfies Prisma.VerificationDocumentSelect;
type Document = Prisma.VerificationDocumentGetPayload<{ select: typeof documentSelect }>;

type Client = Pick<typeof prisma, "verificationDocument">;
type Sent = { buyerProfileId: string | null; documentType: BuyerDocument | "OTHER" | "OWNERSHIP"; id: string; uploadedAt: Date };
export const sentSelect = { buyerProfileId: true, documentType: true, id: true, uploadedAt: true } as const satisfies Prisma.VerificationDocumentSelect;

/** A newer paper of the same kind that the buyer has not taken back. */
export async function newerPaper(client: Client, { buyerProfileId, documentType, id, uploadedAt }: Sent) {
  return client.verificationDocument.findFirst({
    orderBy: [{ uploadedAt: "desc" }, { id: "desc" }], select: { id: true },
    where: {
      buyerProfileId, documentType, id: { not: id }, reviewStatus: { not: "WITHDRAWN" },
      OR: [{ uploadedAt: { gt: uploadedAt } }, { id: { gt: id }, uploadedAt }],
    },
  });
}

/** Whether the paper behind a badge can be looked at again. The desk has only the newest of each kind that gives a badge. */
export const canGoBack = async (client: Client, paper: Sent | null) =>
  paper !== null && documentRule(paper.documentType) !== undefined && !(await newerPaper(client, paper));

/**
 * Holds the profile and its paper still, and refuses when the paper is not the way the admin saw it. `isDone` says
 * whether this admin has decided exactly this before.
 */
async function lockForDecision(tx: Tx, actorId: string, { documentId, seen }: { documentId: string; seen: string }, isDone: (document: Document) => boolean) {
  const [found] = await tx.$queryRaw<{ profile: string | null }[]>`SELECT "buyerProfileId" AS profile FROM public."VerificationDocument" WHERE id = ${documentId}`;
  if (!found?.profile) throw notFound();
  await tx.$queryRaw`SELECT 1 FROM public."BuyerProfile" WHERE id = ${found.profile} FOR NO KEY UPDATE`;
  await tx.$queryRaw`SELECT 1 FROM public."VerificationDocument" WHERE id = ${documentId} FOR NO KEY UPDATE`;
  const document = await tx.verificationDocument.findUniqueOrThrow({ select: documentSelect, where: { id: documentId } });
  const rule = documentRule(document.documentType);
  if (!rule) throw notFound();
  const active = activeBadge(document);
  const known = { active, document, name: await lockOwner(tx, actorId, document.userId, { always: Boolean(active) }), profileId: found.profile, rule };
  if (document.reviewStatus === "WITHDRAWN") throw conflict("The buyer took this document back, so there is nothing to decide.");
  if (isDone(document)) return { ...known, done: true };
  if (documentState(document) === seen) return { ...known, done: false };

  const [was, badgeId] = partsOf(seen);
  const ended = document.badgeEvidence.find(({ endedBy, id }) => endedBy && id === badgeId);
  if (ended) throw decidedAlready(active ? "changed until when it counts" : "ended this badge", ended.endedBy, actorId);
  // It waits for another look, or its badge has expired since.
  if (document.reviewStatus === "PENDING" || (!active && document.reviewStatus === "APPROVED" && was === "APPROVED")) throw changedMeanwhile();
  throw decidedAlready(document.reviewStatus === "APPROVED" ? "approved this document" : "rejected this document", document.reviewedBy, actorId);
}

/** The end of that day in Los Angeles. */
function endOfDay(day: string) {
  const summer = new Date(`${day}T23:59:59-07:00`);
  return dayKey(summer) === day && dayKey(new Date(summer.getTime() + 1_000)) !== day ? summer : new Date(`${day}T23:59:59-08:00`);
}

/**
 * Accepts a buyer's paper and gives the badge it proves in the same step, so nobody is verified without a badge. It
 * counts until the day the paper says, or as long as its kind can when it says none or a later one, and for homes up to
 * the price a paper about money `covers`. The badge of an older paper ends in the same moment. Pressed again with
 * another day or price, it changes the badge.
 */
export async function approveDocument(actorId: string, { covers, validUntil, ...input }: { covers?: number; documentId: string; seen: string; validUntil?: string }) {
  requireConfidentialDocumentAccess(); // nobody can have looked at it
  const now = new Date();
  const longest = (document: Document) => longestDay(approvedOn(document, now), documentRule(document.documentType)!);
  const amountOf = ({ documentType }: Document) => (isAboutMoney(documentRule(documentType)!) ? covers ?? null : null);
  const isSo = (document: Document) => {
    const badge = activeBadge(document);
    return Boolean(badge?.expiresAt) && dayKey(badge!.expiresAt!) === lastDay(longest(document), validUntil) && numberOf(badge!.coversBudget) === amountOf(document);
  };
  return inTransaction(async (tx) => {
    const { active, document, done, name, profileId, rule } = await lockForDecision(tx, actorId, input, (it) => it.reviewedBy?.id === actorId && isSo(it));
    const day = lastDay(longest(document), validUntil);
    const amount = amountOf(document);
    const answer = { changed: sawBadge(input.seen), covers: amount, day, name, rule };
    if (done) return answer;
    if (isAboutMoney(rule) && amount === null) throw invalid(`Enter the highest price this ${rule.short} is enough for.`, { covers: `Enter the highest price this ${rule.short} is enough for.` });
    if (longest(document) < dayKey(now)) throw conflict(`This ${rule.short} has counted for ${rule.days} days already. The buyer has to send a current one.`);
    if (day < dayKey(now)) throw invalid(`That day is over. Reject the ${rule.short} as out of date.`, { validUntil: `That day is over. Reject the ${rule.short} as out of date.` });
    if (isSo(document)) throw conflict("This document is already approved like that.");
    if (!active && await newerPaper(tx, document)) throw conflict("The buyer has sent a newer document since. Decide that one.");

    await tx.verificationDocument.update({
      data: { rejectionReason: null, reviewedAt: now, reviewedByUserId: actorId, reviewStatus: "APPROVED" }, select: { id: true }, where: { id: document.id },
    });
    await tx.buyerBadge.updateMany({
      data: { endedAt: now, endedByUserId: actorId, endedReason: active ? OTHER_WORDS : REPLACED, status: "REVOKED" },
      where: { badgeType: rule.badge, buyerProfileId: profileId, status: "ACTIVE" },
    });
    const badge = await tx.buyerBadge.create({
      data: {
        badgeType: rule.badge, buyerProfileId: profileId, coversBudget: amount, evidenceDocumentId: document.id, expiresAt: endOfDay(day), grantedAt: now, grantedByUserId: actorId, issuedAt: now,
        source: "Reviewed document",
      },
      select: { id: true },
    });
    await audit(tx, {
      action: active ? "badge.date_changed" : "document.approved", actorId, details: { badge: rule.badge, badgeId: badge.id, validUntil: day, ...(amount === null ? {} : { covers: amount }) },
      target: { id: document.id, type: "document" },
    });
    if (!active) {
      const { budgetMax } = await tx.buyerProfile.findUniqueOrThrow({ select: { budgetMax: true }, where: { id: profileId } });
      const wants = numberOf(budgetMax);
      await notify(tx, "BADGE_GRANTED", document.userId, {
        badge: labelOf(BADGES, rule.badge), badgeId: badge.id, covers: amount, href: badgeHref(rule.badge), wants: isCovered(amount, wants) ? null : wants,
      });
    }
    return answer;
  });
}

/** Turns a paper down, or takes back an approval together with its badge. The badge of an older paper stays. */
export async function rejectDocument(actorId: string, { note, reason, ...input }: { documentId: string; note?: string; reason: string; seen: string }) {
  const badgeEnded = sawBadge(input.seen);
  const words = reasonText(badgeEnded ? BADGE_ENDINGS : DOCUMENT_REJECTIONS, reason, note);
  if (!words) throw changedMeanwhile(); // a reason for the other of the two decisions
  const isDone = ({ badgeEvidence, rejectionReason, reviewedBy }: Document) => (badgeEnded
    ? badgeEvidence.some(({ endedBy, endedReason, id }) => id === partsOf(input.seen)[1] && endedBy?.id === actorId && endedReason === words)
    : reviewedBy?.id === actorId && rejectionReason === words);
  return inTransaction(async (tx) => {
    const { active, document, done, name, rule } = await lockForDecision(tx, actorId, input, isDone);
    const answer = { badgeEnded, name, rule };
    if (done) return answer;
    if (active) { // always possible, also while papers can't be opened
      await endNow(tx, actorId, { badge: { badgeType: rule.badge, evidenceDocument: document, id: active.id }, reason, userId: document.userId, words });
      return answer;
    }
    requireConfidentialDocumentAccess();
    const now = new Date();
    await tx.verificationDocument.update({
      data: { rejectionReason: words, reviewedAt: now, reviewedByUserId: actorId, reviewStatus: "REJECTED" }, select: { id: true }, where: { id: document.id },
    });
    await audit(tx, { action: "document.rejected", actorId, details: { document: rule.value, reason: words }, target: { id: document.id, type: "document" } });
    await notify(tx, "DOCUMENT_REJECTED", document.userId, {
      decision: now.toISOString(), documentId: document.id, href: badgeHref(rule.badge), label: rule.sentence, reason: words,
    });
    return answer;
  });
}

/** Ends any badge early, also one without a paper behind it, and also while its buyer is suspended. */
export async function endBadge(actorId: string, { badgeId, note, reason }: { badgeId: string; note?: string; reason: string }) {
  const words = reasonText(BADGE_ENDINGS, reason, note);
  return inTransaction(async (tx) => {
    const badge = await tx.buyerBadge.findUnique({ select: { buyerProfileId: true }, where: { id: badgeId } });
    if (!badge) throw notFound();
    await tx.$queryRaw`SELECT 1 FROM public."BuyerProfile" WHERE id = ${badge.buyerProfileId} FOR NO KEY UPDATE`;
    const now = await tx.buyerBadge.findUniqueOrThrow({
      select: {
        badgeType: true, buyerProfile: { select: { userId: true } }, endedBy: { select: personSelect }, endedReason: true, evidenceDocument: { select: sentSelect }, id: true,
        status: true,
      },
      where: { id: badgeId },
    });
    const { userId } = now.buyerProfile;
    const answer = { badge: labelOf(BADGES, now.badgeType), name: await lockOwner(tx, actorId, userId, { always: true }) };
    if (now.status === "EXPIRED") throw conflict("This badge has expired already.");
    if (now.status === "REVOKED") {
      if (now.endedBy?.id === actorId && now.endedReason === words) return answer;
      throw decidedAlready("ended this badge", now.endedBy, actorId);
    }
    await endNow(tx, actorId, { badge: now, reason, userId, words });
    return answer;
  });
}

/**
 * The badge first: when its paper falls, the database would end it without a reason and without telling anybody. A paper
 * that was approved by mistake waits for a decision again, so its buyer has nothing to send.
 */
async function endNow(tx: Tx, actorId: string, { badge, reason, userId, words }: {
  badge: { badgeType: Badge; evidenceDocument: Sent | null; id: string }; reason: string; userId: string; words: string;
}) {
  const now = new Date();
  const [again, paper] = [isOurMistake(reason), badge.evidenceDocument];
  // The pages offer this reason only as long as it can.
  if (again && !(await canGoBack(tx, paper))) throw conflict("The buyer has sent a newer document since. Choose another reason.");
  await tx.buyerBadge.update({ data: { endedAt: now, endedByUserId: actorId, endedReason: words, status: "REVOKED" }, select: { id: true }, where: { id: badge.id } });
  if (paper) {
    await tx.verificationDocument.updateMany({
      data: again ? UNDECIDED : { rejectionReason: words, reviewedAt: now, reviewedByUserId: actorId, reviewStatus: "REJECTED" },
      where: { id: paper.id, reviewStatus: "APPROVED" },
    });
  }
  await audit(tx, {
    action: "badge.ended", actorId, details: { again, badge: badge.badgeType, ...(paper ? { document: paper.id } : {}), reason: words },
    target: { id: badge.id, type: "badge" },
  });
  await notify(tx, "BADGE_ENDED", userId, { badge: labelOf(BADGES, badge.badgeType), badgeId: badge.id, href: badgeHref(badge.badgeType), reason: words });
}
