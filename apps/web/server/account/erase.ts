import { prisma, type Prisma } from "@liber/db";
import { audit } from "../audit";
import { inTransaction, type Tx } from "../core/db";
import { personState } from "../admin/accounts";
import { changedMeanwhile } from "../admin/decided";
import { conflict, notFound, unavailable } from "../core/errors";
import { forgetAtStripe } from "../identity/forget";
import { isLive } from "../payments/stripe";
import { deletedEmail } from "../people";
import { throwAway } from "../uploads/session";
import { CLOSED, COMES_BACK_DAYS } from "./door";

type Reader = Pick<Tx, "messageReport" | "sellerSubscription" | "user">;

/** Why an account can't be deleted now, as an admin reads it. */
async function refuseWhenHeld(client: Reader, userId: string, seen: string | undefined) {
  const person = await client.user.findUnique({ select: { erasedAt: true, status: true, suspendedAt: true }, where: { id: userId } });
  if (!person || person.erasedAt) throw notFound();
  if (person.status === "ACTIVE") throw conflict("This account is in use. Only a closed or suspended one can be deleted.");
  if (seen !== undefined && personState(person) !== seen) throw changedMeanwhile();
  const open = { OR: [{ reportedUserId: userId }, { reporterUserId: userId }], status: { in: ["IN_REVIEW", "OPEN"] } } satisfies Prisma.MessageReportWhereInput;
  if (await client.messageReport.count({ take: 1, where: open })) throw conflict("A report from or about them is open. Decide it first.");
  const running = { isLive: isLive(), status: { not: "ENDED" }, userId } satisfies Prisma.SellerSubscriptionWhereInput;
  if (await client.sellerSubscription.count({ take: 1, where: running })) throw conflict("Their plan hasn't ended at Stripe yet. Try again once it has.");
}

/**
 * Deletes what LiberDoor and Stripe know about somebody, for good. What they wrote to others, and the letters they sent, stay with the
 * others as long as one of them is here, under "Deleted account". What was paid stays as numbers. The row of the account stays too,
 * with nothing in it: the chats point to it. `actorId`: an admin, or nobody when the time was up. `seen`: which suspension they looked at.
 */
export async function eraseAccount(userId: string, actorId: string | null, seen?: string) {
  await refuseWhenHeld(prisma, userId, seen);
  // Stripe first. When it can't be reached, everything is still here and can be tried again.
  await forgetAtStripe(userId).catch((error: unknown) => { throw unavailable(error); });
  await inTransaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM public."User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
    await refuseWhenHeld(tx, userId, seen);
    await emptyLog(tx, userId);
    await dropFiles(tx, userId);
    await dropRows(tx, userId);
    await emptyAccount(tx, userId);
    await dropLeftovers(tx, userId);
    await audit(tx, { action: "person.erased", actorId, target: { id: userId, type: "user" } });
  });
}

/** What admins did stays, without the names, the addresses and the words. */
const emptyLog = (tx: Tx, userId: string) => tx.$executeRaw`
  UPDATE public."AdminAuditLog" SET metadata = metadata - ARRAY['address', 'from', 'notes', 'reason', 'to']
  WHERE jsonb_typeof(metadata) = 'object' AND "targetId" IN (
    SELECT ${userId}
    UNION ALL SELECT id FROM public."SellerProperty" WHERE "ownerUserId" = ${userId}::uuid
    UNION ALL SELECT id FROM public."VerificationDocument" WHERE "userId" = ${userId}::uuid
    UNION ALL SELECT id FROM public."BuyerProfile" WHERE "userId" = ${userId}::uuid
    UNION ALL SELECT badge.id FROM public."BuyerBadge" badge JOIN public."BuyerProfile" profile ON profile.id = badge."buyerProfileId" WHERE profile."userId" = ${userId}::uuid
    UNION ALL SELECT id FROM public."Invite" WHERE "sellerId" = ${userId}::uuid)`;

/** The job for uploads removes the files themselves, and tries until it has worked. */
async function dropFiles(tx: Tx, userId: string) {
  // A buyer's upload would go with their profile, and then nobody would know of its file any more.
  await tx.uploadSession.updateMany({ data: { buyerProfileId: null, purpose: "PROPERTY_OWNERSHIP" }, where: { buyerProfileId: { not: null }, ownerUserId: userId } });
  const which = { id: true, propertyId: true, propertyIdentityVersion: true, storagePath: true } as const;
  const [papers, photos] = [
    await tx.verificationDocument.findMany({ select: which, where: { fileRemovedAt: null, userId } }), await tx.propertyImage.findMany({ select: which, where: { property: { ownerUserId: userId } } }),
  ];
  await throwAway(tx, papers.map((paper) => ({ ...paper, ownerUserId: userId, purpose: "PROPERTY_OWNERSHIP" as const })));
  await throwAway(tx, photos.map((photo) => ({ ...photo, ownerUserId: userId, purpose: "PROPERTY_IMAGE" as const })));
}

/** One after the other, because a transaction has only one connection. */
async function dropRows(tx: Tx, userId: string) {
  const mine = { userId };
  const ofProfile = { buyerProfile: mine };
  await tx.propertyVerificationDecision.deleteMany({ where: { property: { ownerUserId: userId } } });
  await tx.propertyImage.deleteMany({ where: { property: { ownerUserId: userId } } });
  await tx.buyerBadge.deleteMany({ where: ofProfile });
  await tx.verificationDocument.deleteMany({ where: mine });
  await tx.buyerProfile.updateMany({ data: EMPTY_PROFILE, where: mine });
  await tx.buyerDesiredServiceArea.deleteMany({ where: ofProfile });
  // Also what others have written down about them.
  await tx.sellerBuyerMark.deleteMany({ where: { OR: [{ sellerId: userId }, ofProfile] } });
  await tx.savedSearchHit.deleteMany({ where: ofProfile });
  await tx.savedSearch.deleteMany({ where: mine });
  await tx.buyersShown.deleteMany({ where: { sellerId: userId } });
  await tx.loiDraft.deleteMany({ where: { ownerUserId: userId } });
  await tx.loiOwnCosts.deleteMany({ where: mine });
  await tx.userBlock.deleteMany({ where: { OR: [{ blockedUserId: userId }, { blockerUserId: userId }] } });
  await tx.notification.deleteMany({ where: mine });
  await tx.notificationPreference.deleteMany({ where: mine });
  await tx.emailOutbox.deleteMany({ where: mine });
  await tx.sellerAccess.deleteMany({ where: mine });
  await tx.invite.updateMany({ data: { buyerNote: null }, where: ofProfile });
  await tx.identityCheck.deleteMany({ where: { status: "UNPAID", userId } });
  await tx.identityCheck.updateMany({ data: { nameOnId: "", next: null, problem: null }, where: mine });
}

/** Nobody can log in with it or find it. Supabase keeps the row, because ours hangs on it. */
async function emptyAccount(tx: Tx, userId: string) {
  await tx.$executeRaw`DELETE FROM auth.sessions WHERE user_id = ${userId}::uuid`;
  await tx.$executeRaw`DELETE FROM auth.identities WHERE user_id = ${userId}::uuid`;
  await tx.$executeRaw`DELETE FROM auth.mfa_factors WHERE user_id = ${userId}::uuid`;
  await tx.$executeRaw`DELETE FROM auth.one_time_tokens WHERE user_id = ${userId}::uuid`;
  await tx.$executeRaw`DELETE FROM auth.audit_log_entries WHERE payload->>'actor_id' = ${userId}`;
  // The address of the person follows by itself (app_private.handle_update_user).
  await tx.$executeRaw`
    UPDATE auth.users SET email = ${deletedEmail(userId)}, encrypted_password = NULL, raw_user_meta_data = '{}', phone = NULL, email_change = '', phone_change = '', confirmation_token = '',
      recovery_token = '', email_change_token_new = '', email_change_token_current = '', phone_change_token = '', reauthentication_token = '', updated_at = now()
    WHERE id = ${userId}::uuid`;
  await tx.$executeRaw`
    UPDATE public."User" SET name = NULL, roles = '{}', "avatarVariant" = 'avatarka:animals:0', "lastActiveAt" = NULL, "planCheckoutId" = NULL, "erasedAt" = timezone('utc', now()),
      "suspendedReason" = 'This account was deleted.', "updatedAt" = timezone('utc', now())
    WHERE id = ${userId}::uuid`;
}

const EMPTY_PROFILE = {
  bathroomsMin: null, bedroomsMin: null, bio: null, budgetMax: null, budgetMin: null, conditions: [], downPayment: null, financing: null, homeTypes: [], lotSizeMax: null, lotSizeMin: null,
  mustHaves: [], niceToHaves: [], pausedAt: null, publishedAt: null, squareFeetMax: null, squareFeetMin: null, status: "DRAFT", timeline: null, yearBuiltMin: null,
} as const satisfies Prisma.BuyerProfileUpdateManyMutationInput;
/** The other side knows the address from the chat. The rest was only the owner's. */
const EMPTY_HOME = {
  attestationVersion: null, authorityAttestedAt: null, authorityAttestedByUserId: null, authorityAttestedIdentityVersion: null, condition: null, description: null, features: [], hoaMonthly: null,
  ownershipVerificationStatus: "NOT_SUBMITTED", price: null, recordOwner: null, recordOwnerVersion: null, testApprovedVersion: null,
} as const satisfies Prisma.SellerPropertyUncheckedUpdateManyInput;

/** Chats whose two sides are both gone, and profiles and homes that no chat points to any more, theirs and the other side's. */
async function dropLeftovers(tx: Tx, userId: string) {
  await tx.$queryRaw`SELECT app_private.forget_deals(${userId}::uuid)`;
  await tx.buyerProfile.deleteMany({ where: { invites: { none: {} }, reports: { none: {} }, user: { erasedAt: { not: null } } } });
  await tx.sellerProperty.deleteMany({ where: { invites: { none: {} }, owner: { erasedAt: { not: null } } } });
  await tx.$executeRaw`
    UPDATE public."BuyerProfile" SET "hiddenAs" = NULL, "hiddenAt" = NULL, "hiddenByUserId" = NULL, "hiddenReason" = NULL WHERE "userId" = ${userId}::uuid`;
  await tx.sellerProperty.updateMany({ data: { ...EMPTY_HOME, archivedAt: new Date() }, where: { ownerUserId: userId } });
}

/** Whoever closed their account and has not come back. What holds one of them is looked at again the next day. */
export async function eraseClosed(deadline: number) {
  const due = await prisma.user.findMany({
    orderBy: { suspendedAt: "asc" }, select: { id: true }, take: 50,
    where: {
      erasedAt: null, messageReportsFiled: { none: { status: { in: ["IN_REVIEW", "OPEN"] } } }, messageReportsReceived: { none: { status: { in: ["IN_REVIEW", "OPEN"] } } },
      sellerSubscriptions: { none: { isLive: isLive(), status: { not: "ENDED" } } }, status: "SUSPENDED",
      suspendedAt: { lt: new Date(Date.now() - COMES_BACK_DAYS * 86_400_000) }, suspendedReason: CLOSED,
    },
  });
  let erased = 0;
  let problem: unknown;
  for (const { id } of due) {
    if (Date.now() > deadline) break;
    await eraseAccount(id, null).then(() => { erased += 1; }, (error: unknown) => { problem ??= error; }); // one that fails holds up nobody behind it
  }
  if (problem) throw problem;
  return erased;
}
