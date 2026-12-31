import { prisma, Prisma } from "@liber/db";

/** Where a home stands on its way to invites. Price and photos are not part of it: they can come at any time. */
export type HomeStatus =
  /** `deletable`: nobody was ever invited to it or has checked it, so it can go for good. `sold`: its seller put it away by saying that the sale has closed. */
  | { deletable: boolean; kind: "ARCHIVED"; sold: boolean }
  /** Without an address nobody can check who owns it. */
  | { kind: "NEEDS_DETAILS" }
  | { kind: "NEEDS_PROOF" }
  /** Waits for a decision since `since`. `reason`: why again, when LiberDoor has taken an approval back by mistake. */
  | { kind: "IN_REVIEW"; reason?: string; since: string }
  /** The reviewer's words to the seller. */
  | { kind: "REJECTED"; reason: string | null }
  /** `test`: opened for invites while the team tests, without anybody checking the ownership. */
  | { kind: "READY"; test: boolean };

type Row = {
  archived: boolean; deletable: boolean; hasAddress: boolean; id: string; ownership: "APPROVED" | "NOT_SUBMITTED" | "PENDING" | "REJECTED"; ready: boolean;
  reason: string | null; refusedAt: Date | null; since: Date | null; sold: boolean;
};

/**
 * Where this seller's homes stand; homes that are not theirs are missing from the answer. The only place that decides
 * it. "Ready" is the database's own word, which also admits the invites.
 */
export async function homeStatuses(sellerId: string, homeIds?: string[], client: Pick<typeof prisma, "$queryRaw"> = prisma): Promise<Map<string, HomeStatus>> {
  if (homeIds && !homeIds.length) return new Map();
  const rows = await client.$queryRaw<Row[]>`
    SELECT home.id, home.ready, home."archivedAt" IS NOT NULL AS archived, home."ownershipVerificationStatus"::text AS ownership, home."authorityAttestedAt" AS since,
      home."addressLine1" IS NOT NULL AND home.zip IS NOT NULL AS "hasAddress",
      home."archivedAt" IS NOT NULL AND home."ownershipVerificationStatus" = 'NOT_SUBMITTED'
        AND NOT EXISTS (SELECT 1 FROM public."Invite" invite WHERE invite."propertyId" = home.id)
        AND NOT EXISTS (SELECT 1 FROM public."PropertyVerificationDecision" decision WHERE decision."propertyId" = home.id) AS deletable,
      -- Both in one moment, see server/loi/outcome.ts. Whoever brings the home back and archives it once more has not sold it again.
      EXISTS (SELECT 1 FROM public."LoiNegotiation" letter WHERE letter."propertyId" = home.id AND letter."saleClosedAt" = home."archivedAt") AS sold,
      refused.notes AS reason, refused."reviewedAt" AS "refusedAt"
    FROM public."SellerProperty" home
    LEFT JOIN LATERAL (
      SELECT decision.notes, decision."reviewedAt" FROM public."PropertyVerificationDecision" decision
      WHERE decision."propertyId" = home.id AND decision."propertyIdentityVersion" = home."identityVersion" AND decision.decision = 'REJECTED'
      ORDER BY decision."reviewedAt" DESC LIMIT 1) refused ON true
    WHERE home."ownerUserId" = ${sellerId}::uuid ${homeIds ? Prisma.sql`AND home.id = ANY (${homeIds}::text[])` : Prisma.empty}`;
  return new Map(rows.map((row) => [row.id, statusOf(row)]));
}

function statusOf({ archived, deletable, hasAddress, ownership, ready, reason, refusedAt, since, sold }: Row): HomeStatus {
  if (archived) return { deletable, kind: "ARCHIVED", sold };
  if (ready) return { kind: "READY", test: ownership !== "APPROVED" };
  if (ownership === "PENDING" && since) return refusedAt && refusedAt > since ? { kind: "IN_REVIEW", ...(reason ? { reason } : {}), since: refusedAt.toISOString() } : { kind: "IN_REVIEW", since: since.toISOString() };
  if (ownership === "REJECTED") return { kind: "REJECTED", reason };
  return { kind: hasAddress ? "NEEDS_PROOF" : "NEEDS_DETAILS" };
}
