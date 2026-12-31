import { prisma, type Prisma } from "@liber/db";
import { isOurMistake } from "@liber/validators";
import type { DealCount } from "../../lib/admin-text";
import type { HomeFacts } from "../../lib/home-facts";
import { placeText } from "../../lib/home-text";
import { isForOthers } from "../admin/decided";
import { knownAbout, type Known } from "../admin/known";
import { accountName, accountPerson, type AccountPerson } from "../admin/names";
import { countDeals } from "../admin/open-deals";
import { findDeals, unfinishedDeals } from "../deals/deals";
import { homeFacts, homeSelect } from "../homes/facts";
import { isNamed } from "../homes/records-answer";
import { personSelect } from "../people";
import { homePapers, homeState, reasonIn, verifiedTwin, waitingTwin } from "./homes";
import { paperOf, type Paper } from "./paper";

const caseSelect = {
  ...homeSelect, addressFingerprint: true, archivedAt: true, authorityAttestedAt: true, authorityAttestedIdentityVersion: true, ownerUserId: true, recordOwner: true, recordOwnerVersion: true,
  owner: {
    select: {
      ...personSelect, _count: { select: { sellerProperties: { where: { archivedAt: null } } } }, createdAt: true,
      identityChecks: { orderBy: { verifiedAt: "desc" }, select: { nameOnId: true, verifiedAt: true }, take: 1, where: { status: "VERIFIED" } },
      sellerAccess: { select: { status: true } }, status: true,
    },
  },
} as const satisfies Prisma.SellerPropertySelect;
type Row = Prisma.SellerPropertyGetPayload<{ select: typeof caseSelect }>;

export type HomeDecision = {
  at: string;
  by: string;
  /** Before the seller changed the address. */
  forOldAddress: boolean;
  id: string;
  /** What was looked at then, where it is no longer the paper on the page. */
  papers: { id: string; label: string }[];
  /** For the seller. */
  reason: string | null;
  /** `REOPENED`: approved by mistake, so it waits for a decision again. */
  what: "APPROVED" | "REJECTED" | "REOPENED" | "TAKEN_BACK";
};
export type HomeCase = {
  /** Street, unit and place in one line, the way it has to be on the paper. */
  address: string;
  archived: boolean;
  /** When the seller said that this home is theirs to sell. */
  attestedAt: string | null;
  /** Newest first. */
  decisions: HomeDecision[];
  home: HomeFacts;
  /** It belongs to the admin who asks, and there is another one to decide it. */
  mine: boolean;
  owner: AccountPerson & { access: NonNullable<Row["owner"]["sellerAccess"]>["status"] | null; homes: number; known: Known; since: string; suspended: boolean };
  papers: { address: Paper | null; photoId: Paper | null };
  /** Whom the county has as the owner of this address, and whether that can be this account. Null: not known. */
  recorded: { matches: boolean; owner: string } | null;
  /** The name on the ID that Stripe has checked for this account. */
  checked: { at: string; name: string } | null;
  /** The same address a second time: verified already, or waiting for a decision too. Usually on somebody else's account. */
  rival: { href: string; owner: string; verified: boolean } | null;
  /** For the forms: what was there when this was read. */
  seen: string;
  status: Row["ownershipVerificationStatus"];
  /** What goes on hold when the approval is taken back. */
  unfinished: DealCount;
};

const paperThen = { id: true, reviewStatus: true } as const;

/** A home with everything an admin needs to decide whose it is. The caller has checked that it is an admin who asks. */
export async function homeCase(id: string, adminId: string): Promise<HomeCase | null> {
  const row = await prisma.sellerProperty.findUnique({ select: caseSelect, where: { id } });
  if (!row) return null;
  const [papers, verified, waiting, decisions, deals, known, mine] = await Promise.all([
    homePapers(prisma, row),
    verifiedTwin(prisma, row),
    waitingTwin(prisma, row),
    prisma.propertyVerificationDecision.findMany({
      orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
      select: {
        addressEvidenceDocument: { select: paperThen }, checklist: true, decision: true, governmentIdDocument: { select: paperThen }, id: true, notes: true,
        propertyIdentityVersion: true, reviewedAt: true, reviewer: { select: personSelect },
      },
      take: 20,
      where: { propertyId: id },
    }),
    unfinishedDeals(prisma, { propertyId: id }).then((ids) => findDeals(prisma, ids)),
    knownAbout(row.ownerUserId, adminId),
    isForOthers(adminId, row.ownerUserId),
  ]);
  const home = homeFacts(row);
  const attested = row.authorityAttestedIdentityVersion === row.identityVersion ? row.authorityAttestedAt : null;
  const rival = verified ?? waiting;
  return {
    address: [home.address, placeText(home)].filter(Boolean).join(", "),
    archived: row.archivedAt !== null,
    attestedAt: attested?.toISOString() ?? null,
    decisions: decisions.map((one, index) => {
      const before = decisions[index + 1];
      const takenBack = before?.decision === "APPROVED" && before.propertyIdentityVersion === one.propertyIdentityVersion;
      return {
        at: one.reviewedAt.toISOString(), by: accountName(one.reviewer), forOldAddress: one.propertyIdentityVersion !== row.identityVersion, id: one.id,
        papers: ([["Photo ID", one.governmentIdDocument, papers.photoId], ["Bill or tax statement", one.addressEvidenceDocument, papers.address]] as const)
          .flatMap(([label, then, now]) => (then.reviewStatus === "WITHDRAWN" || then.id === now?.id ? [] : [{ id: then.id, label }])),
        reason: one.notes,
        what: one.decision === "APPROVED" ? "APPROVED" : isOurMistake(reasonIn(one.checklist)) ? "REOPENED" : takenBack ? "TAKEN_BACK" : "REJECTED",
      };
    }),
    home,
    mine,
    owner: {
      ...accountPerson(row.owner), access: row.owner.sellerAccess?.status ?? null, homes: row.owner._count.sellerProperties, known, since: row.owner.createdAt.toISOString(),
      suspended: row.owner.status === "SUSPENDED",
    },
    papers: { address: papers.address && paperOf(papers.address), photoId: papers.photoId && paperOf(papers.photoId) },
    checked: row.owner.identityChecks[0] ? { at: row.owner.identityChecks[0].verifiedAt!.toISOString(), name: row.owner.identityChecks[0].nameOnId! } : null,
    recorded: row.recordOwner && row.recordOwnerVersion === row.identityVersion ? { matches: isNamed(row.recordOwner, row.owner.name ?? ""), owner: row.recordOwner } : null,
    rival: rival && { href: `/admin/homes/${rival.id}`, owner: accountName(rival.owner), verified: Boolean(verified) },
    seen: homeState(row, papers),
    status: row.ownershipVerificationStatus,
    unfinished: countDeals(deals),
  };
}
