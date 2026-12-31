import { prisma, Prisma } from "@liber/db";
import { BUYER_DOCUMENTS, CASE_LISTS, valuesOf, type CaseList } from "@liber/validators";
import { isLive } from "../payments/stripe";
import { newestOfItsKind } from "../verification/paper";

export type CaseKind = "DOCUMENT" | "HOME" | "PROFILE" | "REPORT" | "SELLER";
export type Waiting = {
  /** Of the home, document, report or buyer profile; of the account for a seller. */
  id: string;
  kind: CaseKind;
  /** The account it is about. */
  person: string;
  since: Date;
  urgent: boolean;
};

/** These come first, however long the others have waited: somebody may be in danger or about to lose money. */
export const URGENT_REPORTS = ["DISCRIMINATORY_CONTENT", "FRAUD_OR_SCAM", "HARASSMENT_OR_THREAT", "OFF_PLATFORM_PAYMENT_REQUEST"];

/**
 * Whether the seller behind `access` waits for an admin. Only whoever was decided about before does, or has a verified home
 * without the access that comes with it: the others get theirs with their first verified home (openAccess in
 * verification/homes.ts).
 */
export const asksForAccess = Prisma.sql`(access.status = 'PENDING' AND (access."reviewedAt" IS NOT NULL OR EXISTS (
    SELECT 1 FROM public."SellerProperty" home WHERE home."ownerUserId" = access."userId" AND home.ready)))`;

/**
 * Everything an admin has to decide, one row for each decision: the only place that says what "waiting" means.
 * A home waits once its papers for the present address are there: a bill, and a photo ID unless Stripe has checked one. Of a
 * buyer's papers of one kind only the newest counts. A hidden profile comes back when the buyer has changed it. What
 * suspended people sent waits with them.
 */
const waiting = () => Prisma.sql`
  SELECT 'SELLER' AS kind, access."userId"::text AS id, access."userId" AS person, NULL::uuid AS reporter, access."updatedAt" AS since, false AS urgent
  FROM public."SellerAccess" access JOIN public."User" seller ON seller.id = access."userId" AND 'SELLER' = ANY (seller.roles)
  WHERE ${asksForAccess}
  UNION ALL
  SELECT 'HOME', home.id, home."ownerUserId", NULL, greatest(papers."sentAt", home."authorityAttestedAt"), false
  FROM public."SellerProperty" home
  JOIN LATERAL (
    SELECT max(paper."uploadedAt") AS "sentAt" FROM public."VerificationDocument" paper
    WHERE paper."propertyId" = home.id AND paper."propertyIdentityVersion" = home."identityVersion" AND paper."reviewStatus" IN ('PENDING', 'APPROVED')
    HAVING count(DISTINCT paper."ownershipEvidenceKind") = 2 OR (bool_or(paper."ownershipEvidenceKind" = 'PROPERTY_ADDRESS_PROOF')
      AND EXISTS (SELECT 1 FROM public."IdentityCheck" checked WHERE checked."userId" = home."ownerUserId" AND checked.status = 'VERIFIED' AND checked."isLive" = ${isLive()}))
  ) papers ON true
  WHERE home."ownershipVerificationStatus" = 'PENDING' AND home."archivedAt" IS NULL
  UNION ALL
  SELECT 'DOCUMENT', paper.id, paper."userId", NULL, paper."uploadedAt", false
  FROM public."VerificationDocument" paper
  WHERE paper."reviewStatus" = 'PENDING' AND paper."buyerProfileId" IS NOT NULL AND paper."documentType"::text = ANY (${valuesOf(BUYER_DOCUMENTS)}::text[])
    AND ${newestOfItsKind}
  UNION ALL
  SELECT 'PROFILE', profile.id, profile."userId", NULL, profile."lastRefreshedAt", false
  FROM public."BuyerProfile" profile WHERE profile."hiddenAt" IS NOT NULL AND profile."lastRefreshedAt" > profile."hiddenAt"
  UNION ALL
  SELECT 'REPORT', report.id::text, report."reportedUserId", report."reporterUserId", report."createdAt", report.category::text = ANY (${URGENT_REPORTS}::text[])
  FROM public."MessageReport" report WHERE report.status IN ('OPEN', 'IN_REVIEW')`;

/**
 * A report is still to be answered when the person it is about is already suspended. What is from or about an admin
 * themselves is not on their desk as long as another admin is there to decide it, and that is never the one it is about
 * (isForOthers). Without an admin: for all of them together.
 */
const decidable = (adminId?: string) => Prisma.sql`(
  SELECT item.* FROM (${waiting()}) item JOIN public."User" account ON account.id = item.person
  WHERE (account.status = 'ACTIVE' OR item.kind = 'REPORT') AND ${adminId ? Prisma.sql`(${adminId}::uuid NOT IN (item.person, coalesce(item.reporter, item.person)) OR NOT EXISTS (
    SELECT 1 FROM public."User" other WHERE other.id NOT IN (${adminId}::uuid, item.person) AND other.status = 'ACTIVE' AND 'ADMIN' = ANY (other.roles)))` : Prisma.sql`true`})`;

/** How many decisions wait for this admin, or for all of them, in a SELECT that also reads other things. */
export const waitingFor = (adminId?: string) => Prisma.sql`(SELECT count(*)::integer FROM ${decidable(adminId)} decidable)`;

export async function waitingTotal(adminId: string) {
  const [{ total }] = await prisma.$queryRaw<[{ total: number }]>`SELECT ${waitingFor(adminId)} AS total`;
  return total;
}

const KINDS: Record<Exclude<CaseList, "all">, CaseKind> = {
  documents: "DOCUMENT", homes: "HOME", profiles: "PROFILE", reports: "REPORT", sellers: "SELLER",
};

/** Urgent ones first, then whoever has waited longest. */
export async function waitingCases(list: CaseList, adminId?: string, limit = 1_000) {
  return prisma.$queryRaw<Waiting[]>`
    SELECT kind, id, person::text AS person, since, urgent FROM ${decidable(adminId)} decidable
    WHERE ${list === "all" ? Prisma.sql`true` : Prisma.sql`kind = ${KINDS[list]}`}
    ORDER BY urgent DESC, since, id LIMIT ${limit}`;
}

export async function waitingCounts(adminId?: string): Promise<Record<CaseList, number>> {
  const rows = await prisma.$queryRaw<{ count: number; kind: CaseKind }[]>`
    SELECT kind, count(*)::integer AS count FROM ${decidable(adminId)} decidable GROUP BY kind`;
  const of = (kind: CaseKind) => rows.find((row) => row.kind === kind)?.count ?? 0;
  const counts = Object.fromEntries(Object.entries(KINDS).map(([list, kind]) => [list, of(kind)])) as Record<Exclude<CaseList, "all">, number>;
  return { all: rows.reduce((sum, { count }) => sum + count, 0), ...counts };
}

/** The page that decides it. A seller's access and a hidden profile are decided on the person's own page. */
export function caseHref({ id, kind, person }: Pick<Waiting, "id" | "kind" | "person">) {
  if (kind === "HOME") return `/admin/homes/${id}`;
  if (kind === "DOCUMENT") return `/admin/documents/${id}`;
  if (kind === "REPORT") return `/admin/reports/${id}`;
  return `/admin/people/${person}`;
}

export type CaseFrame = {
  /** Its place in the list, from 1. 0 once nothing about it is waiting any more. */
  at: number;
  list: CaseList;
  /** The one after it, back at the first one after the last. Null when there is no other. */
  next: string | null;
  of: number;
  /** The one before it. Null for the first. */
  previous: string | null;
};

/** Where a case stands in the list it was opened from. */
export async function caseFrame(list: CaseList, href: string, adminId: string): Promise<CaseFrame> {
  const pages = [...new Set((await waitingCases(list, adminId)).map(caseHref))];
  const place = pages.indexOf(href);
  const there = (page: string | undefined) => (page && page !== href ? `${page}?show=${list}` : null);
  return { at: place + 1, list, next: there(pages[(place + 1) % pages.length]), of: pages.length, previous: there(pages[place - 1]) };
}

/** For a page: `show` is what its address says about the list it was opened from. */
export async function openedFrom(show: string | string[] | undefined, href: string, adminId: string) {
  const list = CASE_LISTS.find((one) => one === show);
  return list ? caseFrame(list, href, adminId) : null;
}
