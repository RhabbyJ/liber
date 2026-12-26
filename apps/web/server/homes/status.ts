import { prisma, Prisma } from "@liber/db";

/** Where a home stands on its way to invites. Price and photos are not part of it: they can come at any time. */
export type HomeStatus =
  /** `deletable`: nobody was ever invited to it or has checked it, so it can go for good. */
  | { deletable: boolean; kind: "ARCHIVED" }
  /** Without an address nobody can check who owns it. */
  | { kind: "NEEDS_DETAILS" }
  | { kind: "NEEDS_PROOF" }
  /** Sent for review at `since`. */
  | { kind: "IN_REVIEW"; since: string }
  /** The reviewer's words to the seller. */
  | { kind: "REJECTED"; reason: string | null }
  /** `test`: opened for invites while the team tests, without anybody checking the ownership. */
  | { kind: "READY"; test: boolean };

type Row = {
  archived: boolean; deletable: boolean; hasAddress: boolean; id: string; ownership: "APPROVED" | "NOT_SUBMITTED" | "PENDING" | "REJECTED"; ready: boolean;
  reason: string | null; since: Date | null;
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
      (SELECT decision.notes FROM public."PropertyVerificationDecision" decision
        WHERE decision."propertyId" = home.id AND decision."propertyIdentityVersion" = home."identityVersion" AND decision.decision = 'REJECTED'
        ORDER BY decision."reviewedAt" DESC LIMIT 1) AS reason
    FROM public."SellerProperty" home
    WHERE home."ownerUserId" = ${sellerId}::uuid ${homeIds ? Prisma.sql`AND home.id = ANY (${homeIds}::text[])` : Prisma.empty}`;
  return new Map(rows.map((row) => [row.id, statusOf(row)]));
}

function statusOf({ archived, deletable, hasAddress, ownership, ready, reason, since }: Row): HomeStatus {
  if (archived) return { deletable, kind: "ARCHIVED" };
  if (ready) return { kind: "READY", test: ownership !== "APPROVED" };
  if (ownership === "PENDING" && since) return { kind: "IN_REVIEW", since: since.toISOString() };
  if (ownership === "REJECTED") return { kind: "REJECTED", reason };
  return { kind: hasAddress ? "NEEDS_PROOF" : "NEEDS_DETAILS" };
}
