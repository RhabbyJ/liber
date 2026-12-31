import { prisma } from "@liber/db";
import type { HomeFacts } from "../../lib/home-facts";
import type { MissingPart } from "../../lib/property-steps";
import type { SessionUser } from "../authz";
import { countMatches } from "../search/matches";
import { homeFacts, homeSelect } from "./facts";
import { homeStatuses, type HomeStatus } from "./status";
import { homeTalks, type HomeTalks } from "./talks";

export type OwnHome = {
  /** How many buyers want a home like this one. Null for an account on hold, and without an address. */
  buyers: number | null;
  facts: HomeFacts;
  missing: MissingPart[];
  status: HomeStatus;
  talks: HomeTalks | null;
  version: number;
};

/** Every home of this seller with where it stands. The ones that wait for something only the seller can do come first, then those that buyers want, then the newest. */
export async function ownHomes(user: SessionUser): Promise<OwnHome[]> {
  const [homes, statuses, talks] = await Promise.all([
    covers(user.id).then((ids) => prisma.sellerProperty.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { ...homeSelect, images: { ...homeSelect.images, where: { id: { in: ids } } } }, where: { ownerUserId: user.id },
    })),
    homeStatuses(user.id),
    homeTalks(user.id),
  ]);
  const matches = await countMatches(user, homes.filter(({ addressLine1, archivedAt }) => addressLine1 !== null && !archivedAt).map(({ id }) => id));
  return homes.flatMap((home) => {
    const status = statuses.get(home.id);
    if (!status) return []; // deleted this very moment
    const facts = homeFacts(home);
    return { buyers: matches?.get(home.id)?.exact ?? null, facts, missing: missingParts(facts), status, talks: talks.get(home.id) ?? null, version: home.identityVersion };
  }).sort((a, b) => Number(waits(b)) - Number(waits(a)) || Number(Boolean(b.buyers)) - Number(Boolean(a.buyers)));
}

/** Whether somebody waits for the seller there: LiberDoor for better papers, or buyers for an answer or for the home to be verified again. */
const waits = ({ status, talks }: OwnHome) => status.kind === "REJECTED" || (status.kind === "NEEDS_PROOF" && talks !== null) || Boolean(talks?.yourTurn || talks?.asks.length);

/** The first photo of each home. All of them would be thousands for a list that shows one each. */
async function covers(sellerId: string) {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT ON (photo."propertyId") photo.id FROM public."PropertyImage" photo
    JOIN public."SellerProperty" home ON home.id = photo."propertyId" AND home."identityVersion" = photo."propertyIdentityVersion"
    WHERE home."ownerUserId" = ${sellerId}::uuid ORDER BY photo."propertyId", photo."sortOrder", photo."createdAt", photo.id`;
  return rows.map(({ id }) => id);
}

/** In the order buyers ask for it. */
export function missingParts({ photos, price }: Pick<HomeFacts, "photos" | "price">): MissingPart[] {
  return [...(price === null ? ["price" as const] : []), ...(photos.length ? [] : ["photos" as const])];
}
