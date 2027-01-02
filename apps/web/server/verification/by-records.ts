import { prisma, type Prisma } from "@liber/db";
import { audit } from "../audit";
import { inTransaction, type Tx } from "../core/db";
import { reportError } from "../core/report";
import { homeName } from "../homes/facts";
import { isSameAddress } from "../homes/place";
import { lookUpRecords } from "../homes/records";
import { isOwnerOnRecord } from "../homes/records-answer";
import { checkedId } from "../identity/checked";
import { mayBeBack } from "../identity/same-name";
import { notify } from "../notify/notify";
import { isProof, readVerification } from "../payments/stripe";
import { fittingBuyers } from "../search/matches";
import { lockAddress, verifiedTwin, verifyHome, waitingTwin } from "./homes";

const homeRow = {
  addressFingerprint: true, addressLine1: true, addressLine2: true, archivedAt: true, authorityAttestedIdentityVersion: true, city: true, id: true, identityVersion: true,
  ownerUserId: true, ownershipVerificationStatus: true, propertyType: true, recordOwner: true, recordOwnerVersion: true, zip: true,
} as const satisfies Prisma.SellerPropertySelect;
type Home = Prisma.SellerPropertyGetPayload<{ select: typeof homeRow }>;

/** The seller has given their word for this address, and nobody has decided about it yet. */
const isOpen = ({ archivedAt, authorityAttestedIdentityVersion, identityVersion, ownershipVerificationStatus: status }: Home) =>
  !archivedAt && authorityAttestedIdentityVersion === identityVersion && (status === "NOT_SUBMITTED" || status === "PENDING");

/**
 * Verifies a home without papers and without anybody looking. The ID that Stripe has checked carries this address, and the
 * county has the person on it as the owner. Both are needed: names repeat, and a tenant lives there too. True when it is
 * verified now. In every doubt nothing happens, and the seller sends a paper for an admin to decide: a home they do not live
 * in, another name, a trust or a company, somebody else who claims the same address, a home they have sold here, or a "no"
 * that an admin has said before: to this seller about any home, to anybody about this address, or to somebody of the same
 * name. Another address and back again, or a new account, would otherwise be the way around it.
 */
export async function verifyByRecords(homeId: string): Promise<boolean> {
  const before = await prisma.sellerProperty.findUnique({ select: homeRow, where: { id: homeId } });
  if (!before || !isOpen(before) || !isProof()) return false;
  const id = await checkedId(prisma, before.ownerUserId);
  if (!id || !await isOnId(id.sessionId, before)) return false;
  await fillOwner(before);
  const fits = await fittingBuyers(homeId);

  return inTransaction(async (tx) => {
    // The account first, as everywhere else.
    await tx.$queryRaw`SELECT 1 FROM public."User" WHERE id = ${before.ownerUserId}::uuid FOR SHARE`;
    await tx.$queryRaw`SELECT 1 FROM public."SellerProperty" WHERE id = ${homeId} FOR NO KEY UPDATE`;
    const home = await tx.sellerProperty.findUniqueOrThrow({
      select: { ...homeRow, owner: { select: { sellerAccess: { select: { status: true } }, status: true } } }, where: { id: homeId },
    });
    const access = home.owner.sellerAccess?.status;
    if (!isOpen(home) || home.owner.status !== "ACTIVE" || access === "REJECTED" || access === "SUSPENDED") return false;
    // The address on the ID was compared with this one.
    if (home.identityVersion !== before.identityVersion) return false;
    if (!home.recordOwner || home.recordOwnerVersion !== home.identityVersion || !isOwnerOnRecord(home.recordOwner, id.name)) return false;
    if (await isForAPerson(tx, home) || await mayBeBack(tx, home.ownerUserId)) return false;
    await lockAddress(tx, home.addressFingerprint);
    if (await verifiedTwin(tx, home) || await waitingTwin(tx, home)) return false;

    const decision = await verifyHome(tx, home, { actorId: null, checklist: { nameOnId: id.name, owner: home.recordOwner }, fits });
    await audit(tx, { action: "home.matched", actorId: null, details: { address: homeName(home), decision, version: home.identityVersion }, target: { id: homeId, type: "home" } });
    return true;
  });
}

/** Decided already, refused before, or sold by this very seller: the county can take months to write down the new owner. */
async function isForAPerson(tx: Tx, { addressFingerprint, id, identityVersion, ownerUserId }: Home) {
  const [{ found }] = await tx.$queryRaw<[{ found: boolean }]>`
    SELECT EXISTS (
      SELECT 1 FROM public."PropertyVerificationDecision" said JOIN public."SellerProperty" home ON home.id = said."propertyId"
      WHERE home.id = ${id} AND said."propertyIdentityVersion" = ${identityVersion}::integer
        OR said.decision = 'REJECTED' AND (home."ownerUserId" = ${ownerUserId}::uuid OR home."addressFingerprint" = ${addressFingerprint} AND home."identityVersion" = said."propertyIdentityVersion")
    ) OR EXISTS (
      SELECT 1 FROM public."LoiNegotiation" letter JOIN public."SellerProperty" home ON home.id = letter."propertyId"
      WHERE letter."sellerUserId" = ${ownerUserId}::uuid AND letter."saleClosedAt" IS NOT NULL AND home."addressFingerprint" = ${addressFingerprint}) AS found`;
  return found;
}

/** Asked for each time and never kept: where somebody lives is nobody's business here. */
async function isOnId(sessionId: string | null, home: Home) {
  if (!sessionId) return false;
  try {
    const address = (await readVerification(sessionId)).verified_outputs?.address;
    if (!address?.line1 || !address.postal_code) return false;
    return await isSameAddress(prisma, { addressLine1: address.line1, addressLine2: address.line2, city: address.city ?? "", state: "CA", zip: address.postal_code }, home);
  } catch (error) {
    await reportError("The address on a checked ID could not be read.", error);
    return false;
  }
}

/** Public records may not have been asked when this address was saved, or nobody could be reached. */
export async function fillOwner({ addressLine1, addressLine2, city, id, identityVersion, ownerUserId, propertyType, recordOwnerVersion, zip }: Omit<Home, "addressFingerprint" | "archivedAt" | "authorityAttestedIdentityVersion" | "ownershipVerificationStatus" | "recordOwner">) {
  if (recordOwnerVersion === identityVersion || !addressLine1 || !city || !zip) return;
  const record = await lookUpRecords(ownerUserId, { addressLine1, addressLine2, city, state: "CA", zip }, propertyType);
  if (record?.owner) await prisma.sellerProperty.updateMany({ data: { recordOwner: record.owner, recordOwnerVersion: identityVersion }, where: { id, identityVersion } });
}

/** As soon as somebody's ID is checked: every home they have already said is theirs. Where that does not settle it, they hear that a paper does. */
export async function verifyHomesOf(userId: string) {
  const homes = await prisma.sellerProperty.findMany({
    select: homeRow, where: { archivedAt: null, authorityAttestedIdentityVersion: { not: null }, ownershipVerificationStatus: { in: ["NOT_SUBMITTED", "PENDING"] }, ownerUserId: userId },
  });
  for (const { id, identityVersion } of homes.filter(isOpen)) {
    if (await verifyByRecords(id)) continue;
    await inTransaction(async (tx) => {
      const home = await tx.sellerProperty.findFirst({
        select: { addressLine1: true, addressLine2: true, city: true, propertyType: true, zip: true },
        where: {
          archivedAt: null, authorityAttestedIdentityVersion: identityVersion, id, identityVersion, ownershipVerificationStatus: "NOT_SUBMITTED",
          owner: { OR: [{ sellerAccess: null }, { sellerAccess: { status: { notIn: ["REJECTED", "SUSPENDED"] } } }], status: "ACTIVE" },
        },
      });
      if (home) await notify(tx, "HOME_NEEDS_PAPER", userId, { home: homeName(home), propertyId: id, version: identityVersion });
    });
  }
}
