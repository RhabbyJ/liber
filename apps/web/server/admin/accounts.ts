import { prisma, Prisma } from "@liber/db";
import { isOurMistake, PROFILE_HIDINGS, reasonText, SELLER_HOLDS, SELLER_REJECTIONS, SUSPENSIONS } from "@liber/validators";
import { profileWords } from "../../lib/admin-profile";
import { date } from "../../lib/format";
import { CLOSED, COMES_BACK_DAYS } from "../account/door";
import { forgetLoginCodes } from "../account/second-step";
import { audit } from "../audit";
import { buyerFacts, buyerSelect } from "../buyers/facts";
import { inTransaction, type Tx } from "../core/db";
import { conflict, invalid, notFound } from "../core/errors";
import { endDeals, findDeals, unfinishedDeals } from "../deals/deals";
import { compareAgain } from "../identity/check";
import { notify, queueMail } from "../notify/notify";
import { isLive } from "../payments/stripe";
import { personSelect } from "../people";
import { testingMode } from "../testing-mode";
import { changedMeanwhile, decidedAlready, isForOthers, lockOwner, ownCase, partsOf, stateOf, suspendedAccount } from "./decided";
import { accountName } from "./names";
import { countDeals } from "./open-deals";
import { queueSignIn } from "./sign-in";
import { admins, hasRoleFromTesting } from "./test-admins";

type Reason = { note?: string; reason: string };

/**
 * Admins are changed one after the other, and whoever does it must still be one. Together with "not yourself" this is
 * why there is always at least one left: two admins who remove each other at the same moment cannot both succeed.
 */
async function lockAdmins(tx: Tx, actorId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('admins', 0)) IS NULL AS done`;
  const actor = await tx.user.findUnique({ select: { roles: true, status: true }, where: { id: actorId } });
  if (actor?.status !== "ACTIVE" || !actor.roles.includes("ADMIN")) throw notFound();
}

/** Not from what only names them: a message that tells them something would wait for this, and this for its chat. */
async function lockPerson(tx: Tx, userId: string) {
  await tx.$queryRaw`SELECT 1 FROM public."User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
  const person = await tx.user.findUnique({
    select: {
      buyerProfile: { select: { id: true } }, email: true, erasedAt: true, id: true, lastActiveAt: true, name: true, roles: true, status: true, suspendedAt: true, suspendedBy: { select: personSelect },
      suspendedReason: true,
    },
    where: { id: userId },
  });
  if (!person) throw notFound();
  return { ...person, name: accountName(person), ownName: person.name };
}

/** Which suspension an admin was looking at. */
export const personState = ({ status, suspendedAt }: { status: string; suspendedAt: Date | null }) => stateOf(status, suspendedAt);

/**
 * Shuts an account: logged out everywhere, nothing of theirs shows, and what they had begun with others ends for good,
 * so nobody waits for an answer that cannot come. Restoring brings back the account, not the chats.
 */
export async function suspendPersonIn(tx: Tx, actorId: string, { note, reason, userId }: Reason & { userId: string }) {
  if (userId === actorId) throw invalid("You can't suspend your own account.");
  await lockAdmins(tx, actorId);
  const person = await lockPerson(tx, userId);
  const words = reasonText(SUSPENSIONS, reason, note);
  // Whoever has closed the account themselves can still be suspended: otherwise leaving would be the way around it.
  if (person.status === "SUSPENDED" && person.suspendedReason !== CLOSED) {
    if (person.suspendedBy?.id === actorId && person.suspendedReason === words) return { ended: countDeals([]), name: person.name };
    throw decidedAlready("suspended this account", person.suspendedBy, actorId);
  }
  const { at, ended } = await shut(tx, person, actorId, words);
  await queueMail(tx, { eventKey: `ACCOUNT_SUSPENDED:${at}`, href: "/login", kind: "ACCOUNT_SUSPENDED", subjectId: at, userId });
  await audit(tx, { action: "person.suspended", actorId, details: { ...ended, reason: words }, target: { id: userId, type: "user" } });
  return { ended, name: person.name };
}

/** By an admin, or by its owner. */
async function shut(tx: Tx, { buyerProfile, id: userId }: { buyerProfile: { id: string } | null; id: string }, actorId: string, words: string) {
  const now = new Date();
  await tx.user.update({
    data: { status: "SUSPENDED", suspendedAt: now, suspendedByUserId: actorId, suspendedReason: words }, select: { id: true }, where: { id: userId },
  });
  const inviteIds = [
    ...await unfinishedDeals(tx, { sellerId: userId }), ...buyerProfile ? await unfinishedDeals(tx, { buyerProfileId: buyerProfile.id }) : [],
  ];
  const deals = await findDeals(tx, inviteIds);
  const endedIds = await endDeals(tx, { actorId, inviteIds, reason: "ADMIN" });
  const ended = countDeals(deals.filter(({ inviteId }) => endedIds.includes(inviteId)));
  await tx.$executeRaw`DELETE FROM auth.sessions WHERE user_id = ${userId}::uuid`;
  await queueSignIn(tx, userId, "BAN_USER");
  return { at: now.toISOString(), ended };
}

/** Somebody leaves. Like a suspension, only that they wanted it, so an admin can bring the account back when they ask. */
export async function closeAccount(userId: string) {
  return inTransaction(async (tx) => {
    const person = await lockPerson(tx, userId);
    if (person.status === "SUSPENDED") return;
    if (person.roles.includes("ADMIN") && !testingMode()) throw conflict("You're an admin. Ask another admin to take that role first.");
    const { at, ended } = await shut(tx, person, userId, CLOSED);
    const until = date(new Date(Date.parse(at) + COMES_BACK_DAYS * 86_400_000));
    await queueMail(tx, { data: { until }, eventKey: `ACCOUNT_CLOSED:${at}`, href: "/login", kind: "ACCOUNT_CLOSED", subjectId: at, userId });
    await audit(tx, { action: "person.closed", actorId: userId, details: ended, target: { id: userId, type: "user" } });
  });
}

export const suspendPerson = (actorId: string, input: Reason & { userId: string }) => inTransaction((tx) => suspendPersonIn(tx, actorId, input));

/** Lifts the suspension the admin has seen, not a newer one. Like the two below: when it is so already, nothing happens, and that is the answer. */
export async function restorePerson(actorId: string, { seen, userId }: { seen: string; userId: string }) {
  return inTransaction(async (tx) => {
    const person = await lockPerson(tx, userId);
    if (person.status === "ACTIVE") return { name: person.name };
    if (person.erasedAt) throw conflict("This account was deleted. There is nothing left to restore.");
    if (personState(person) !== seen) throw decidedAlready("suspended this account again", person.suspendedBy, actorId);
    const now = new Date();
    // The job for plans has stopped it since (settleDue in plans/plans.ts).
    const cancelled = await tx.sellerSubscription.count({ where: { isLive: isLive(), readAt: { gte: person.suspendedAt ?? now }, renews: false, userId } }) > 0;
    await tx.user.update({
      data: { status: "ACTIVE", suspendedAt: null, suspendedByUserId: null, suspendedReason: null }, select: { id: true }, where: { id: userId },
    });
    await queueSignIn(tx, userId, "UNBAN_USER");
    await audit(tx, { action: "person.restored", actorId, target: { id: userId, type: "user" } });
    await notify(tx, "ACCOUNT_RESTORED", userId, { cancelled, decision: now.toISOString() });
    return { name: person.name };
  });
}

/**
 * Whoever has sent papers cannot change their own name any more, because it was compared with them. An admin can, who has
 * seen the papers. `seen` is the name that was there.
 */
export async function renamePerson(actorId: string, { name, seen, userId }: { name: string; seen: string; userId: string }) {
  await inTransaction(async (tx) => {
    const person = await lockPerson(tx, userId);
    if (await isForOthers(actorId, userId, tx)) throw ownCase();
    if (person.ownName === name) return;
    if ((person.ownName ?? "") !== seen) throw changedMeanwhile();
    await tx.user.update({ data: { name }, select: { id: true }, where: { id: userId } });
    await audit(tx, { action: "person.renamed", actorId, details: { from: person.name, to: name }, target: { id: userId, type: "user" } });
    await notify(tx, "NAME_CHANGED", userId, { decision: new Date().toISOString(), name });
  });
  await compareAgain(userId);
  return { name };
}

/** Also for somebody who has the role from testing mode: from then on it is theirs because an admin wants it (`kept`). */
export async function addAdmin(actorId: string, userId: string) {
  return inTransaction(async (tx) => {
    await lockAdmins(tx, actorId);
    const person = await lockPerson(tx, userId);
    if (person.status !== "ACTIVE") throw suspendedAccount();
    const kept = person.roles.includes("ADMIN");
    if (kept && !await hasRoleFromTesting(userId, tx)) return { kept, name: person.name };
    // Until then a stranger may have signed up with this name and address, and the first login writes down the roles of the sign-up.
    if (!kept && !person.lastActiveAt) throw conflict(`${person.name} hasn't logged in yet, so nobody knows if the email is theirs. Make them an admin once they have.`);
    if (!kept) await tx.user.update({ data: { roles: [...person.roles, "ADMIN"] }, select: { id: true }, where: { id: userId } });
    await audit(tx, { action: kept ? "admin.kept" : "admin.added", actorId, target: { id: userId, type: "user" } });
    if (!kept) await notify(tx, "ADMIN_ADDED", userId, { decision: new Date().toISOString() });
    return { kept, name: person.name };
  });
}

export async function removeAdmin(actorId: string, userId: string) {
  if (testingMode()) throw conflict("While LiberDoor is in testing mode, everybody is an admin.");
  if (userId === actorId) throw invalid("You can't take away your own admin role. Ask another admin.");
  return inTransaction(async (tx) => {
    await lockAdmins(tx, actorId);
    const person = await lockPerson(tx, userId);
    if (!person.roles.includes("ADMIN")) return { name: person.name };
    await tx.user.update({ data: { roles: person.roles.filter((role) => role !== "ADMIN") }, select: { id: true }, where: { id: userId } });
    await forgetLoginCodes(tx, [userId]);
    await audit(tx, { action: "admin.removed", actorId, target: { id: userId, type: "user" } });
    return { name: person.name };
  });
}

/** For an admin whose phone is gone. They are logged out everywhere, and set up another one with their next login. */
export async function resetLoginCode(actorId: string, userId: string) {
  if (userId === actorId) throw invalid("Ask another admin to reset your login code.");
  return inTransaction(async (tx) => {
    await lockAdmins(tx, actorId);
    const person = await lockPerson(tx, userId);
    if (!await forgetLoginCodes(tx, [userId])) return { name: person.name };
    await tx.$executeRaw`DELETE FROM auth.sessions WHERE user_id = ${userId}::uuid`;
    await audit(tx, { action: "admin.code_reset", actorId, target: { id: userId, type: "user" } });
    await notify(tx, "ADMIN_CODE_RESET", userId, { decision: new Date().toISOString() });
    return { name: person.name };
  });
}

/**
 * Once testing mode is off: takes the role from everybody who only has it from there. Whoever presses stays, and so do the
 * admins somebody has chosen. The role is read with every request, so it is gone at once and nobody has to be logged out.
 */
export async function keepOnlyMe(actorId: string) {
  if (testingMode()) throw conflict("While LiberDoor is in testing mode, everybody is an admin.");
  return inTransaction(async (tx) => {
    await lockAdmins(tx, actorId);
    const testing = (await admins(tx)).filter((one) => one.testing).map(({ id }) => id);
    if (!testing.length) return { removed: 0 };
    const leaving = testing.filter((id) => id !== actorId);
    await tx.$executeRaw`
      UPDATE public."User" SET roles = array_remove(roles, 'ADMIN'::public."UserRole"), "updatedAt" = timezone('utc', now())
      WHERE id IN (SELECT id FROM public."User" WHERE id = ANY (${leaving}::uuid[]) ORDER BY id FOR NO KEY UPDATE)`;
    await forgetLoginCodes(tx, leaving);
    for (const id of leaving) await audit(tx, { action: "admin.removed", actorId, target: { id, type: "user" } });
    await audit(tx, { action: "admin.kept", actorId, details: { self: true }, target: { id: actorId, type: "user" } });
    return { removed: leaving.length };
  });
}

type Access = { status: string; updatedAt: Date } | null | undefined;
/** Asking again after a rejection is a new request, so it is another state too. */
export const sellerState = (access: Access) => (access ? stateOf(access.status, access.updatedAt) : "NONE");

type SellerCase = { seen: string; userId: string };
type Asked = { status: "APPROVED" | "PENDING" | "REJECTED" | "SUSPENDED"; words: string | null };

/**
 * Holds a seller's access still. Somebody with the role and without a row is a request that was never written down.
 * `done`: this admin decided exactly this before.
 */
async function lockAccess(tx: Tx, actorId: string, { seen, userId }: SellerCase, asked: Asked) {
  const person = await lockPerson(tx, userId);
  if (!person.roles.includes("SELLER")) throw conflict("This person isn't a seller.");
  if (await isForOthers(actorId, userId, tx)) throw ownCase();
  if (person.status !== "ACTIVE") throw suspendedAccount();
  const access = await tx.sellerAccess.findUnique({ select: { reason: true, reviewedBy: { select: personSelect }, status: true, updatedAt: true }, where: { userId } });
  const known = { before: access?.status ?? "PENDING", name: person.name };
  if (sellerState(access) === seen) return { ...known, done: false };
  if (access?.reviewedBy?.id === actorId && access.status === asked.status && access.reason === asked.words) return { ...known, done: true };
  if (!access || access.status === "PENDING") throw changedMeanwhile();
  throw decidedAlready({ APPROVED: "approved this seller", REJECTED: "rejected this seller", SUSPENDED: "put this seller on hold" }[access.status], access.reviewedBy, actorId);
}

async function decideAccess(tx: Tx, actorId: string, userId: string, { status, words }: Asked) {
  const now = new Date();
  const data = { reason: words, reviewedAt: now, reviewedByUserId: actorId, status };
  await tx.sellerAccess.upsert({ create: { ...data, userId }, select: { id: true }, update: data, where: { userId } });
  return now.toISOString();
}

/** Lets a seller see and invite buyers, for the first time or again. */
export async function approveSeller(actorId: string, { seen, userId }: SellerCase) {
  const asked = { status: "APPROVED", words: null } as const;
  const restored = partsOf(seen)[0] === "SUSPENDED";
  return inTransaction(async (tx) => {
    const { before, done, name } = await lockAccess(tx, actorId, { seen, userId }, asked);
    if (done) return { name, restored };
    if (before === "APPROVED") throw conflict("This seller is approved already.");
    const decision = await decideAccess(tx, actorId, userId, asked);
    await audit(tx, { action: restored ? "seller.restored" : "seller.approved", actorId, target: { id: userId, type: "user" } });
    await notify(tx, "SELLER_APPROVED", userId, { decision });
    return { name, restored };
  });
}

export async function rejectSeller(actorId: string, { note, reason, seen, userId }: Reason & SellerCase) {
  const words = reasonText(SELLER_REJECTIONS, reason, note);
  const asked = { status: "REJECTED", words } as const;
  return inTransaction(async (tx) => {
    const { before, done, name } = await lockAccess(tx, actorId, { seen, userId }, asked);
    if (done) return { name };
    if (before !== "PENDING" && before !== "REJECTED") throw changedMeanwhile();
    const decision = await decideAccess(tx, actorId, userId, asked);
    await audit(tx, { action: "seller.rejected", actorId, details: { reason: words }, target: { id: userId, type: "user" } });
    await notify(tx, "SELLER_REJECTED", userId, { decision, reason: words });
    return { name };
  });
}

/** Takes an approved seller's access away. Their invites and chats go on hold and come back with the access. Approved by mistake: it waits for a decision again, and says so. */
export async function suspendSeller(actorId: string, { note, reason, seen, userId }: Reason & SellerCase) {
  const words = reasonText(SELLER_HOLDS, reason, note);
  const again = isOurMistake(reason);
  const asked = { status: again ? "PENDING" : "SUSPENDED", words } as const;
  return inTransaction(async (tx) => {
    const { before, done, name } = await lockAccess(tx, actorId, { seen, userId }, asked);
    if (done) return { again, name };
    if (before !== "APPROVED") throw changedMeanwhile();
    const decision = await decideAccess(tx, actorId, userId, asked);
    await audit(tx, { action: again ? "seller.reopened" : "seller.suspended", actorId, details: { reason: words }, target: { id: userId, type: "user" } });
    await notify(tx, "SELLER_SUSPENDED", userId, { decision, reason: words });
    return { again, name };
  });
}

/** After a rejection only: a hold is not the seller's to undo. The earlier reason stays for whoever decides next. True when it is being checked now. */
export async function askAgain(userId: string) {
  return inTransaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM public."SellerAccess" WHERE "userId" = ${userId}::uuid FOR NO KEY UPDATE`;
    const { count } = await tx.sellerAccess.updateMany({ data: { status: "PENDING" }, where: { status: "REJECTED", userId } });
    if (count) await audit(tx, { action: "seller.asked_again", actorId: userId, target: { id: userId, type: "user" } });
    return await tx.sellerAccess.count({ where: { status: "PENDING", userId } }) > 0;
  });
}

/** Whose profile it is. */
export async function ownerOfProfile(id: string) {
  const profile = await prisma.buyerProfile.findUnique({ select: { userId: true }, where: { id } });
  if (!profile) throw notFound();
  return profile.userId;
}

type Profile = { hiddenAt: Date | null; lastRefreshedAt: Date };
/** Since when it is hidden, and when its buyer last saved it: nobody decides about words that they have not read. */
export const profileState = ({ hiddenAt, lastRefreshedAt }: Profile) => stateOf(hiddenAt, lastRefreshedAt);

type ProfileCase = { buyerProfileId: string; seen: string };
/** `words` is the reason for hiding it, or null for showing it. `done`: this admin did exactly this before, or it shows already. */
async function lockProfile(tx: Tx, actorId: string, { buyerProfileId, seen }: ProfileCase, words: string | null) {
  await tx.$queryRaw`SELECT 1 FROM public."BuyerProfile" WHERE id = ${buyerProfileId} FOR NO KEY UPDATE`;
  const profile = await tx.buyerProfile.findUnique({
    select: { ...buyerSelect, hiddenAt: true, hiddenBy: { select: personSelect }, hiddenReason: true, status: true, userId: true }, where: { id: buyerProfileId },
  });
  if (!profile) throw notFound();
  const known = { name: await lockOwner(tx, actorId, profile.userId), profile };
  if (words === null && !profile.hiddenAt) return { ...known, done: true };
  if (profileState(profile) === seen) return { ...known, done: false };
  if (stateOf(profile.hiddenAt) === partsOf(seen)[0]) throw changedMeanwhile(); // by the buyer
  if (!profile.hiddenAt) throw conflict("This profile is no longer hidden.");
  if (profile.hiddenBy?.id === actorId && profile.hiddenReason === words) return { ...known, done: true };
  throw decidedAlready("hid this profile", profile.hiddenBy, actorId);
}

/**
 * Hides a profile from sellers, or keeps it hidden with a new reason. It comes back to the admins as soon as the buyer
 * has changed it, with what it says now beside it (`hiddenAs`). The buyer's invites and chats are on hold until then.
 */
export async function hideProfileIn(tx: Tx, actorId: string, { buyerProfileId, note, reason, seen }: Reason & ProfileCase, now = new Date()) {
  const words = reasonText(PROFILE_HIDINGS, reason, note);
  const again = partsOf(seen)[0] !== "-";
  const { done, name, profile } = await lockProfile(tx, actorId, { buyerProfileId, seen }, words);
  if (done) return { again, name };
  await tx.buyerProfile.update({
    data: { hiddenAs: profileWords(buyerFacts(profile)), hiddenAt: now, hiddenByUserId: actorId, hiddenReason: words }, select: { id: true }, where: { id: profile.id },
  });
  await audit(tx, { action: "profile.hidden", actorId, details: { again, reason: words }, target: { id: profile.id, type: "buyer_profile" } });
  await notify(tx, "PROFILE_HIDDEN", profile.userId, { decision: now.toISOString(), reason: words });
  return { again, name };
}
export const hideProfile = (actorId: string, input: Reason & ProfileCase) => inTransaction((tx) => hideProfileIn(tx, actorId, input));

export async function showProfileIn(tx: Tx, actorId: string, input: ProfileCase) {
  const { done, name, profile } = await lockProfile(tx, actorId, input, null);
  if (done) return { name };
  await tx.buyerProfile.update({
    data: { hiddenAs: Prisma.DbNull, hiddenAt: null, hiddenByUserId: null, hiddenReason: null }, select: { id: true }, where: { id: profile.id },
  });
  await audit(tx, { action: "profile.shown", actorId, target: { id: profile.id, type: "buyer_profile" } });
  await notify(tx, "PROFILE_RESTORED", profile.userId, { decision: new Date().toISOString(), listed: profile.status === "ACTIVE" });
  return { name };
}
export const showProfile = (actorId: string, input: ProfileCase) => inTransaction((tx) => showProfileIn(tx, actorId, input));
