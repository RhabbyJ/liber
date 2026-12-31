import { prisma, Prisma } from "@liber/db";
import type { CaseList } from "@liber/validators";
import { waitingCases } from "../admin/waiting";

const DAYS = 90;
/** The newest decisions are asked, and fewer than FEW say nothing about the next one. */
const [MOST, FEW] = [30, 5];
const since = Prisma.sql`timezone('utc', now()) - make_interval(days => ${DAYS})`;

/** What people sent in the last months: `sent` when it was complete, `decided` when an admin first said yes or no. */
const KINDS = {
  DOCUMENT: {
    decided: Prisma.sql`
      SELECT paper."uploadedAt" AS sent, min(entry."createdAt") AS decided
      FROM public."VerificationDocument" paper
      JOIN public."AdminAuditLog" entry ON entry."targetType" = 'document' AND entry."targetId" = paper.id AND entry.action IN ('document.approved', 'document.rejected')
      WHERE paper."buyerProfileId" IS NOT NULL AND paper."uploadedAt" > ${since} GROUP BY paper.id`,
    list: "documents", say: (within: string) => `Most documents are reviewed within ${within}.`,
  },
  HOME: {
    decided: Prisma.sql`
      SELECT greatest(photo."uploadedAt", bill."uploadedAt", CASE WHEN home."authorityAttestedAt" < first.decided THEN home."authorityAttestedAt" END) AS sent, first.decided
      FROM (
        SELECT "propertyId", "governmentIdDocumentId", "addressEvidenceDocumentId", min("reviewedAt") AS decided FROM public."PropertyVerificationDecision" GROUP BY 1, 2, 3
      ) first
      JOIN public."SellerProperty" home ON home.id = first."propertyId"
      LEFT JOIN public."VerificationDocument" photo ON photo.id = first."governmentIdDocumentId"
      JOIN public."VerificationDocument" bill ON bill.id = first."addressEvidenceDocumentId"
      WHERE first.decided > ${since}`,
    list: "homes", say: (within: string) => `Most homes are reviewed within ${within}.`,
  },
  SELLER: {
    decided: Prisma.sql`
      SELECT access."createdAt" AS sent, min(entry."createdAt") AS decided
      FROM public."SellerAccess" access
      JOIN public."AdminAuditLog" entry ON entry."targetType" = 'user' AND entry."targetId" = access."userId"::text AND entry.action IN ('seller.approved', 'seller.rejected')
      WHERE access."createdAt" > ${since} GROUP BY access.id`,
    list: "sellers", say: (within: string) => `Most sellers hear from us within ${within}.`,
  },
} as const satisfies Record<string, { decided: Prisma.Sql; list: CaseList; say: (within: string) => string }>;

const WITHIN = [[3, "a few hours"], [24, "a day"], [48, "two days"], [72, "three days"], [168, "a week"]] as const;

/** Three out of four took no longer than this. */
const most = (hours: number[]) => [...hours].sort((a, b) => a - b)[Math.ceil(hours.length * 0.75) - 1]!;

/**
 * How long a review takes, as one sentence for whoever has just sent something. It is worked out from what really
 * happened, so it is always true, and it is not said at all while there is too little to go by or it takes too long.
 */
export async function reviewTime(kind: keyof typeof KINDS): Promise<string | null> {
  const { decided, list, say } = KINDS[kind];
  const [rows, waiting] = await Promise.all([
    prisma.$queryRaw<{ hours: number }[]>`
      SELECT greatest(0, extract(epoch FROM decided - sent) / 3600)::float8 AS hours FROM (${decided}) review ORDER BY decided DESC LIMIT ${MOST}`,
    waitingCases(list),
  ]);
  if (rows.length < FEW) return null;
  const took = rows.map(({ hours }) => hours);
  // Whoever waits longer than that by now counts too. The others say nothing yet.
  const still = waiting.map((one) => (Date.now() - one.since.getTime()) / 3_600_000).filter((hours) => hours > most(took));
  const hours = most([...took, ...still]);
  const within = WITHIN.find(([limit]) => hours <= limit)?.[1];
  return within ? say(within) : null;
}
