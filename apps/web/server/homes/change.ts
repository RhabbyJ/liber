import { prisma, type Prisma } from "@liber/db";
import { emptied, tidyText, type HomeDetails } from "@liber/validators";
import { firstName } from "../../lib/person";
import { agreedTo, endsNothing, type Ending } from "../../lib/property-ending";
import type { SessionUser } from "../authz";
import { inTransaction, type Tx } from "../core/db";
import { AppError, conflict, invalid } from "../core/errors";
import { limit } from "../core/limit";
import { dealNames, endDeals, findDeals, unfinishedDeals } from "../deals/deals";
import { openLetters } from "../loi/letters";
import { UNDECIDED_PAPER } from "../uploads/documents";
import { throwAway } from "../uploads/session";
import { homePapers, lockAddress, verifiedTwin } from "../verification/homes";
import { refuseWhenListFull } from "./add";
import { findHome, holdHome, lockHome, lockList, refuseWhenMoved, requireSellerWrites } from "./lock";
import { keepPhotoId } from "./ownership";
import { isSameAddress, locate, placeOf, sameHome, type Place, type Typed } from "./place";
import { lookUpRecords } from "./records";
import { homeStatuses } from "./status";

// Everything here can arrive a second time when its answer got lost on the way. What is done already is then no error.

type Target = { homeId: string; version: number };
type Home = Awaited<ReturnType<typeof lockHome>>;
type Facts = Prisma.SellerPropertyUncheckedUpdateInput;

/** Buyers read when something they can see was changed last. A save that leaves everything as it was does not count. */
const noted = (home: Home, facts: Facts) =>
  Object.entries(facts).some(([name, fact]) => name !== "providerPropertyId" && String(fact) !== String(home[name as keyof Home])) ? { changedAt: new Date() } : {};

/** Saves one part of the page and leaves everything else as it is by now. `pick` says what, while nobody else can change the home. */
async function save(user: SessionUser, { homeId, version }: Target, pick: (home: Home, tx: Tx) => Facts | Promise<Facts>) {
  requireSellerWrites(user);
  await inTransaction(async (tx) => {
    const home = await lockHome(tx, user.id, homeId, version);
    const facts = await pick(home, tx);
    await tx.sellerProperty.update({ data: { ...facts, ...noted(home, facts) }, select: { id: true }, where: { id: homeId } });
  });
}

/**
 * Only what somebody really changed, compared with what their boxes were filled with (`was`): another page or device can have
 * saved something else in the meantime. Whoever saves has also looked at what public records said.
 */
export async function saveDetails(user: SessionUser, { homeId, version, was, ...facts }: HomeDetails) {
  await save(user, { homeId, version }, (home) => {
    const changed: Partial<typeof facts> = Object.fromEntries(Object.entries(facts).filter(([name, fact]) => !(name in was) || JSON.stringify(fact) !== JSON.stringify(was[name])));
    const lacks = emptied(changed.propertyType ?? home.propertyType);
    // Bedrooms for a home that has become land on another device.
    const isLost = (name: string) => { const fact = changed[name as keyof typeof facts] ?? null; return fact !== null && !(Array.isArray(fact) && !fact.length); };
    if (Object.keys(lacks).some(isLost)) throw new AppError("HOME_CHANGED", "The type of this home was changed in the meantime. Reload the page to go on.", { status: 409 });
    return { ...changed, ...lacks, providerPropertyId: null };
  });
}

/** Buyers who were invited go by the price, so there always is one from then on. */
export async function savePrice(user: SessionUser, target: Target, price: number | null) {
  await save(user, target, async (home, tx) => {
    if (price === null && home.price !== null && (await unfinishedDeals(tx, { propertyId: home.id })).length) {
      const why = "Buyers you invited go by this price. You can change it, but not remove it.";
      throw invalid(why, { price: why });
    }
    return { price };
  });
}

/** `was`: the text that was changed here. Undefined when that is not known. Somebody else's words, or those of the other device, are not written over. */
export async function saveDescription(user: SessionUser, target: Target, { description, was }: { description: string | null; was?: string | null | undefined }) {
  await save(user, target, (home) => {
    const now = tidyText(home.description);
    if (was !== undefined && now !== was && now !== description) {
      throw new AppError("HOME_CHANGED", "This description was changed in the meantime. Copy your text, then reload the page.", { status: 409 });
    }
    return { description };
  });
}

/** Either it is done, or the person first has to agree to what it ends. `review`: the home left the review and has to be sent again. */
export type Changed = { ask: Ending } | { ask: null; review?: boolean };

/** What only the address itself says, and public records say again about the right one. */
const FROM_RECORDS = { bathrooms: null, bedrooms: null, lotSize: null, parkingSpaces: null, squareFeet: null, stories: null, yearBuilt: null };

/**
 * Another address is another home for everybody who has seen this one: its invites and chats end, and somebody has to check
 * again who owns it. The same address written differently is not. Photos, and papers nobody has decided on, go along. Once
 * somebody was invited, the seller is asked whether it is another home (`other`): then only the photo ID does, which is about
 * the person.
 */
export async function changeAddress(user: SessionUser, { agreed, homeId, other = false, version, ...typed }: Target & Typed & { agreed?: string; other?: boolean }): Promise<Changed> {
  requireSellerWrites(user);
  const place = await placeOf(typed);
  const before = await findHome(prisma, user.id, homeId);
  // Only the unit is another one: the house stands where it stood, and nobody has to be asked for that again.
  const isKnown = (before.lat !== null || before.locatedAt !== null) && isSameHouse(place, before);
  // Every other new address is looked up, also when only what it would end is asked for, and the lookups of a day are for everybody.
  if (!isKnown) await limit({ max: 30, name: "home-locate-day", per: 86_400 }, user.id);
  const located = isKnown ? { ...place, lat: before.lat, lng: before.lng, locatedAt: before.locatedAt } : await locate(place);
  // Its owner is another one, and facts nobody has looked at yet are those of the wrong address.
  const record = await isSameAddress(prisma, located, before) ? null : await lookUpRecords(user.id, located, before.propertyType);

  const done = await inTransaction(async (tx): Promise<Changed & { photoId?: string; version?: number }> => {
    await lockList(tx, user.id);
    const home = await lockHome(tx, user.id, homeId);
    const twin = await sameHome(tx, user.id, located, homeId);
    if (twin) throw conflict(twin.archived ? "You have this home already, in your archive." : "You have this home on your list already.");
    if (!home.addressFingerprint || await isSameAddress(tx, located, home)) {
      const { lat, lng, locatedAt, ...text } = located;
      // It stands where it stood, also when the lookup does not find it this time.
      const spot = { lat: lat ?? home.lat, lng: lng ?? home.lng, locatedAt: locatedAt ?? home.locatedAt };
      await tx.sellerProperty.update({ data: { ...text, ...noted(home, text), ...spot }, select: { id: true }, where: { id: homeId } });
      return { ask: null };
    }
    refuseWhenMoved(home, version);

    const about = { propertyId: homeId, propertyIdentityVersion: version };
    const { inviteIds, ...talks } = await openTalks(tx, user.id, homeId);
    const photos = await tx.propertyImage.count({ where: about });
    const { address, photoId } = await homePapers(tx, home);
    // Photos show the home, and a bill names it. Without either it makes no difference.
    const which = (photos > 0 || address?.reviewStatus === "PENDING") && await tx.invite.count({ take: 1, where: about }) > 0;
    const proof = home.ownershipVerificationStatus === "APPROVED" || home.testApprovedVersion === version;
    const ending: Ending = { ...talks, photos: which ? photos : 0, proof, which };
    if (!endsNothing(ending) && agreed !== agreedTo(ending)) return { ask: ending };

    await endDeals(tx, { actorId: user.id, inviteIds, reason: "HOME_CHANGED" });
    const { identityVersion } = await tx.sellerProperty.update({ data: { ...located, changedAt: new Date() }, select: { identityVersion: true }, where: { id: homeId } });
    await tx.sellerProperty.update({
      data: { recordOwner: record?.owner ?? null, recordOwnerVersion: record?.owner ? identityVersion : null }, select: { id: true }, where: { id: homeId },
    });
    // In a step of its own: together with the old address the database forgets which public record belonged to it.
    if (home.providerPropertyId) {
      await tx.sellerProperty.update({ data: { ...FROM_RECORDS, ...record?.facts, providerPropertyId: record?.id ?? null }, select: { id: true }, where: { id: homeId } });
    }
    const moved = { propertyIdentityVersion: identityVersion };
    const isOther = which && other;
    const papers = isOther ? { ownershipEvidenceKind: "GOVERNMENT_ID" as const } : {};
    if (!isOther) await tx.propertyImage.updateMany({ data: moved, where: about });
    await tx.verificationDocument.updateMany({ data: moved, where: { ...about, ...papers, ...UNDECIDED_PAPER } });
    await tx.uploadSession.updateMany({ data: moved, where: { ...about, ...papers, status: "PENDING" } }); // still on their way
    // Nobody decides on what is left at the former address.
    await tx.verificationDocument.updateMany({ data: { reviewStatus: "WITHDRAWN" }, where: { ...about, reviewStatus: "PENDING" } });
    const review = home.ownershipVerificationStatus === "PENDING";
    return photoId && photoId.reviewStatus !== "REJECTED" ? { ask: null, photoId: photoId.id, review, version: identityVersion } : { ask: null, review };
  });
  if (done.photoId && done.version) await keepPhotoId(user, { homeId, version: done.version }, done.photoId);
  return done.ask ? done : { ask: null, review: done.review };
}

const isSameHouse = (place: Place, home: Home) => place.addressLine1 === home.addressLine1 && place.city === home.city && place.zip === home.zip;

/** Takes a home off the list. It can come back with everything but its invites and chats. */
export async function archiveHome(user: SessionUser, { agreed, homeId }: { agreed?: string; homeId: string }): Promise<Changed> {
  requireSellerWrites(user);
  return inTransaction(async (tx) => {
    const { archivedAt } = await holdHome(tx, user.id, homeId);
    if (archivedAt) return { ask: null };
    const { inviteIds, ...talks } = await openTalks(tx, user.id, homeId);
    const ending: Ending = { ...talks, photos: 0, proof: false, which: false };
    if (!endsNothing(ending) && agreed !== agreedTo(ending)) return { ask: ending };
    await endDeals(tx, { actorId: user.id, inviteIds, reason: "HOME_ARCHIVED" });
    await tx.sellerProperty.update({ data: { archivedAt: new Date() }, select: { id: true }, where: { id: homeId } });
    return { ask: null };
  });
}

/** Its owner has to send it for review again. */
const UNPROVEN = {
  attestationVersion: null, authorityAttestedAt: null, authorityAttestedByUserId: null, authorityAttestedIdentityVersion: null, ownershipVerificationStatus: "NOT_SUBMITTED",
} as const;

/**
 * Brings an archived home back as it was. Only one account can have an address verified: when another one has got there in the
 * meantime, this home has to be verified again (`again`), and nobody hears why.
 */
export async function returnHome(user: SessionUser, { homeId }: { homeId: string }): Promise<{ again: boolean }> {
  requireSellerWrites(user);
  return inTransaction(async (tx) => {
    await lockList(tx, user.id);
    const home = await holdHome(tx, user.id, homeId);
    if (!home.archivedAt) return { again: false };
    const twin = home.addressFingerprint && await tx.sellerProperty.count({
      take: 1, where: { addressFingerprint: home.addressFingerprint, archivedAt: null, ownerUserId: user.id },
    });
    if (twin) throw conflict("You have this home on your list already.");
    await refuseWhenListFull(tx, user.id);
    const verified = home.ownershipVerificationStatus === "APPROVED";
    if (verified) await lockAddress(tx, home.addressFingerprint);
    const again = verified && await verifiedTwin(tx, home) !== null;
    await tx.sellerProperty.update({ data: { archivedAt: null, ...(again ? UNPROVEN : {}) }, select: { id: true }, where: { id: homeId } });
    return { again };
  });
}

/** Takes an archived home away for good, with its photos and papers. Not what somebody else has a part in: an invite, or the team's decision. */
export async function deleteHome(user: SessionUser, { homeId }: { homeId: string }) {
  requireSellerWrites(user);
  await inTransaction(async (tx) => {
    const [home] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public."SellerProperty" WHERE id = ${homeId} AND "ownerUserId" = ${user.id}::uuid FOR UPDATE`;
    if (!home) return;
    const status = (await homeStatuses(user.id, [homeId], tx)).get(homeId);
    if (status?.kind !== "ARCHIVED" || !status.deletable) throw conflict("This home can't be deleted, only archived.");
    const files = { select: { id: true, propertyIdentityVersion: true, storagePath: true }, where: { propertyId: homeId } } as const;
    const about = { ownerUserId: user.id, propertyId: homeId };
    const [photos, papers] = [await tx.propertyImage.findMany(files), await tx.verificationDocument.findMany(files)];
    await throwAway(tx, photos.map((photo) => ({ ...about, ...photo, purpose: "PROPERTY_IMAGE" as const })));
    await throwAway(tx, papers.map((paper) => ({ ...about, ...paper, purpose: "PROPERTY_OWNERSHIP" as const })));
    await tx.sellerProperty.delete({ select: { id: true }, where: { id: homeId } });
  });
}

/** What is open about a home. An agreement, and a letter that waits for an answer, are named: nobody should end one without knowing. */
async function openTalks(tx: Tx, sellerId: string, homeId: string): Promise<Pick<Ending, "chats" | "invites" | "letters" | "tours"> & { inviteIds: string[] }> {
  const found = await unfinishedDeals(tx, { propertyId: homeId });
  // Held still: a first message on its way right now would make a chat of an invite, and the seller agreed to something else.
  await tx.$queryRaw`
    SELECT 1 FROM public."Invite" invite JOIN public."Conversation" conversation ON conversation."inviteId" = invite.id
    WHERE invite.id = ANY (${found}::text[]) ORDER BY invite.id FOR NO KEY UPDATE OF invite, conversation`;
  const deals = (await findDeals(tx, found)).filter(({ phase }) => phase !== "ENDED");
  const inviteIds = deals.map(({ inviteId }) => inviteId);
  const chats = deals.filter(({ phase }) => phase === "OPEN");
  const ids = chats.map(({ conversationId }) => conversationId).sort();
  const letters = await openLetters(tx, sellerId, ids);
  const tours = await tx.tour.findMany({
    orderBy: [{ startsAt: "asc" }, { id: "asc" }], select: { conversationId: true, startsAt: true }, where: { conversationId: { in: ids }, startsAt: { gt: new Date() }, status: "CONFIRMED" },
  });
  const named = new Set([...letters, ...tours].map(({ conversationId }) => conversationId));
  const names = await dealNames(tx, chats.filter(({ conversationId }) => named.has(conversationId)).map(({ inviteId }) => inviteId));
  const buyers = new Map([...names.values()].map(({ buyer, conversationId }) => [conversationId, firstName({ name: buyer })]));
  return {
    chats: chats.length, inviteIds, invites: deals.length - chats.length,
    letters: letters.sort((a, b) => a.state.localeCompare(b.state) || ids.indexOf(a.conversationId) - ids.indexOf(b.conversationId))
      .map(({ conversationId, state }) => ({ name: buyers.get(conversationId)!, state })),
    tours: tours.map(({ conversationId, startsAt }) => ({ at: startsAt!.toISOString(), name: buyers.get(conversationId)! })),
  };
}
