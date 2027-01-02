import { prisma, type Prisma } from "@liber/db";
import type { SavedPhoto } from "../../lib/direct-upload";
import type { HomeFacts } from "../../lib/home-facts";
import type { MissingPart } from "../../lib/property-steps";
import { hasRole, type SellerStatus, type SessionUser } from "../authz";
import { checkAhead, type CheckAhead } from "../identity/check";
import { checkedId } from "../identity/checked";
import { hasStripe } from "../payments/stripe";
import { countMatches } from "../search/matches";
import { isWatched } from "../search/saved-searches";
import { testingMode } from "../testing-mode";
import { UNDECIDED_PAPER } from "../uploads/documents";
import { savedPhoto } from "../uploads/result";
import { homePapers } from "../verification/homes";
import { homeFacts, homeSelect } from "./facts";
import { missingParts } from "./list";
import { knownPhotoId, papersToSend } from "./ownership";
import { homeStatuses, type HomeStatus } from "./status";
import { homeTalks, inviteResults, type HomeTalks, type InviteResults } from "./talks";

export type Paper = { id: string; /** Its file was deleted since. */ isGone: boolean; name: string; /** No decision names it, so it can be taken back. */ removable: boolean; sentAt: string; state: "APPROVED" | "PENDING" | "REJECTED" };
export type HomePage = {
  /** Only an approved seller sees whole profiles and invites. */
  access: SellerStatus | null;
  /** Street, unit, city and ZIP on their own, for changing them. */
  address: { city: string; street: string; unit: string; zip: string };
  /** Who fits it, as in the list of homes. */
  buyers: { close: number; exact: number } | null;
  facts: HomeFacts;
  /** The ID check this seller still has ahead. Null when they need none. */
  idCheck: CheckAhead;
  /** The facts come from public records and the seller has not looked at them yet. */
  fromRecords: boolean;
  missing: MissingPart[];
  ownership: {
    /** The seller has said that this home is theirs to sell. It holds until they change the address. */
    isTheirs: boolean;
    /** The home this seller sent an ID for before. */
    knownId: string | null;
    papers: { address: Paper | null; photoId: Paper | null };
    review: "APPROVED" | "NOT_SUBMITTED" | "PENDING" | "REJECTED";
    toSend: { address: boolean; photoId: boolean };
    /**
     * What this seller has to do. `ID`: have it checked, which can be all. `MATCH`: it is checked, and this home was not compared
     * with county records yet. `PAPERS`: an admin has to look.
     */
    way: "ID" | "MATCH" | "PAPERS";
  };
  photos: SavedPhoto[];
  results: InviteResults;
  status: HomeStatus;
  talks: HomeTalks | null;
  /** An admin tries things out, and may open this home without papers. */
  testing: boolean;
  version: number;
  /** LiberDoor tells the seller about new buyers for it. */
  watched: boolean;
};

const pageSelect = {
  ...homeSelect, images: { ...homeSelect.images, select: { ...homeSelect.images.select, sortOrder: true } }, providerPropertyId: true,
  authorityAttestedIdentityVersion: true,
} as const satisfies Prisma.SellerPropertySelect;

/** One of this seller's own homes with everything its page shows and changes. Null for anybody else's. */
export async function homePage(user: SessionUser, homeId: string): Promise<HomePage | null> {
  const home = await prisma.sellerProperty.findFirst({ select: pageSelect, where: { id: homeId, ownerUserId: user.id } });
  if (!home) return null;
  const version = home.identityVersion;
  const [statuses, talks, results, papers, undecided, known, matches, watched, checked, idCheck] = await Promise.all([
    homeStatuses(user.id, [homeId]),
    homeTalks(user.id),
    inviteResults(user.id, homeId),
    homePapers(prisma, home),
    prisma.verificationDocument.findMany({ select: { id: true }, where: { ...UNDECIDED_PAPER, propertyId: homeId, propertyIdentityVersion: version } }),
    knownPhotoId(user.id, { homeId, version }),
    home.addressLine1 === null || home.archivedAt ? null : countMatches(user, [homeId]),
    user.sellerStatus === "APPROVED" && !home.archivedAt && isWatched(user.id, homeId),
    checkedId(prisma, user.id),
    checkAhead(user.id),
  ]);
  const status = statuses.get(homeId);
  if (!status) return null;
  const facts = homeFacts(home);
  const review = home.ownershipVerificationStatus;
  const paper = (one: typeof papers.address): Paper | null =>
    one && { id: one.id, isGone: one.fileRemovedAt !== null, name: one.originalFilename ?? "Document", removable: undecided.some(({ id }) => id === one.id), sentAt: one.uploadedAt.toISOString(), state: one.reviewStatus as Paper["state"] };
  return {
    access: user.sellerStatus,
    address: { city: home.city ?? "", street: home.addressLine1 ?? "", unit: home.addressLine2 ?? "", zip: home.zip ?? "" },
    buyers: matches?.get(homeId) ?? null,
    facts,
    idCheck,
    fromRecords: home.providerPropertyId !== null,
    missing: missingParts(facts),
    ownership: {
      isTheirs: home.authorityAttestedIdentityVersion === version, knownId: known?.home ?? null, papers: { address: paper(papers.address), photoId: paper(papers.photoId) },
      review, toSend: papersToSend(papers, checked !== null),
      way: !hasStripe() || review === "PENDING" ? "PAPERS" : !checked ? "ID" : review === "NOT_SUBMITTED" && home.authorityAttestedIdentityVersion !== version ? "MATCH" : "PAPERS",
    },
    photos: home.images.filter(({ propertyIdentityVersion }) => propertyIdentityVersion === version).map(savedPhoto),
    results,
    status,
    talks: talks.get(homeId) ?? null,
    testing: testingMode() && hasRole(user, "ADMIN"),
    version,
    watched,
  };
}
