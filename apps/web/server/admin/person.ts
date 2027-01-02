import { prisma } from "@liber/db";
import { BUYER_DOCUMENTS, uuid, valuesOf, type Badge } from "@liber/validators";
import { profileChanges, profileWords, type ProfileChange } from "../../lib/admin-profile";
import type { DealCount } from "../../lib/admin-text";
import type { BuyerFacts } from "../../lib/buyer-facts";
import type { HomeFacts } from "../../lib/home-facts";
import { buyerFacts, buyerSelect } from "../buyers/facts";
import { findDeals, unfinishedDeals } from "../deals/deals";
import { homeFacts, homeSelect, numberOf } from "../homes/facts";
import { homeStatuses, type HomeStatus } from "../homes/status";
import { hasLoginCode } from "../account/second-step";
import { sameNames } from "../identity/same-name";
import { failedMail, type FailedMail } from "../notify/health";
import { hasStripe } from "../payments/stripe";
import { personSelect } from "../people";
import { planOf, planText } from "../plans/plans";
import { testingMode } from "../testing-mode";
import { canGoBack, documentRule, sentSelect } from "../verification/badges";
import { paperOf, paperSelect, type Paper } from "../verification/paper";
import { personState, profileState, sellerState } from "./accounts";
import { isForOthers } from "./decided";
import { idCheckOf, type IdCheck } from "./id-check";
import { knownAbout, type Known } from "./known";
import { accountName, accountPerson, type AccountPerson } from "./names";
import { countDeals, openDeals, type OpenDeal } from "./open-deals";
import { reportLabel } from "./reports";
import { openSignIn } from "./sign-in";
import { hasRoleFromTesting } from "./test-admins";

/** Somebody took a step: when, who, and the words the person reads. */
export type Step = { at: string | null; by: string | null; reason: string | null };
export type AboutReport = {
  at: string;
  category: string;
  href: string;
  id: string;
  other: string;
  /** What an admin did about it, and why. */
  outcome: string | null;
  state: "ACTED" | "DISMISSED" | "OPEN";
};
/** The newest ones, and how many there are besides. */
type Some<T> = { list: T[]; more: number };

export type PersonPage = {
  admin: boolean;
  /** An admin only because of testing mode, now that it is off. */
  adminFromTesting: boolean;
  buyer: {
    /** `again`: the document behind it can be looked at once more. */
    badges: { again: boolean; covers: number | null; id: string; isTest: boolean; type: Badge; until: string | null }[];
    facts: BuyerFacts;
    /** Hidden from sellers, and what the buyer has changed since, if that is known. */
    hidden: (Step & { changedAt: string | null; changes: ProfileChange[] | null }) | null;
    invites: { answered: number; got: number };
    papers: Some<Paper & { href: string; label: string }>;
    profileId: string;
    seen: string;
    status: "ACTIVE" | "DRAFT" | "PAUSED";
    /** What goes on hold when the profile is hidden. */
    unfinished: DealCount;
  } | null;
  /** Invites and chats that aren't over, and those that ended with a sale. */
  deals: Some<OpenDeal>;
  email: string;
  idCheck: IdCheck | null;
  joinedAt: string;
  known: Known;
  lastActiveAt: string | null;
  /** The newest email to them that LiberDoor gave up on. */
  lostMail: FailedMail | null;
  /** It is the admin who asks, and there is another one to decide about them. */
  mine: boolean;
  /** An admin's login code is set up. */
  hasLoginCode: boolean;
  /** The name of the account, empty for somebody who has not said it yet. */
  name: string;
  person: AccountPerson;
  reports: { about: Some<AboutReport>; by: Some<AboutReport> };
  roles: string[];
  /** Which suspension this is, for lifting exactly that one. */
  seen: string;
  seller: {
    access: Step & { status: "APPROVED" | "PENDING" | "REJECTED" | "SUSPENDED" };
    homes: Some<{ facts: HomeFacts; href: string; status: HomeStatus }>;
    invites: { answered: number; sent: number };
    /** "Plus, renews Mar 31, 2027", or null while there are no plans. */
    plan: string | null;
    seen: string;
    /** Since when an admin has to decide about the access. Null for whoever just has no verified home yet. */
    since: string | null;
    unfinished: DealCount;
  } | null;
  /** The login service has not heard yet that this account was suspended or restored. */
  signIn: { failed: boolean; givenUp: boolean } | null;
  suspended: Step | null;
  /** Other accounts that go by the same name, a few at most: the first thing to know about somebody who may be here twice. */
  twins: { email: string; href: string; /** An admin has shut it. */ shut: boolean }[];
  /** Nothing of theirs is here any more. */
  isDeleted: boolean;
  /** What suspending the account would end for good. */
  unfinished: DealCount;
};

const DEALS = 20;
const HOMES = 30;
const PAPERS = 20;
const REPORTS = 10;
const stepOf = (at: Date | null, by: { email: string; name: string | null } | null, reason: string | null): Step => ({ at: at?.toISOString() ?? null, by: by && accountName(by), reason });

/** Everything an admin may know about somebody. The caller has checked that it is an admin who asks. */
export async function personPage(id: string, adminId: string): Promise<PersonPage | null> {
  if (!uuid.safeParse(id).success) return null;
  const isWatched = await isForOthers(adminId, adminId);
  // A report about an admin is for another one, also on the page of whoever wrote it.
  const aboutMe = isWatched ? { reportedUserId: { not: adminId } } : {};
  const row = await prisma.user.findUnique({
    select: {
      ...personSelect, createdAt: true, erasedAt: true, lastActiveAt: true, roles: true, status: true, suspendedAt: true, suspendedBy: { select: personSelect }, suspendedReason: true,
      buyerProfile: { select: { ...buyerSelect, hiddenAs: true, hiddenAt: true, hiddenBy: { select: personSelect }, hiddenReason: true, status: true } },
      sellerAccess: { select: { reason: true, reviewedAt: true, reviewedBy: { select: personSelect }, status: true, updatedAt: true } },
    },
    where: { id },
  });
  if (!row) return null;
  const { buyerProfile: profile, sellerAccess: access } = row;
  const reportSelect = {
    buyerProfileId: true, category: true, createdAt: true, id: true, reportedUser: { select: personSelect }, reporter: { select: personSelect }, resolution: true, status: true,
  } as const;
  const newest = { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }], select: reportSelect, take: REPORTS };
  const [aboutThem, byThem] = [{ AND: [aboutMe, { reportedUserId: id }] }, { AND: [aboutMe, { reporterUserId: id }] }];
  const ofBuyer = { buyerProfileId: profile?.id ?? "", documentType: { in: [...valuesOf(BUYER_DOCUMENTS)] }, reviewStatus: { not: "WITHDRAWN" as const } };
  const [homes, statuses, papers, badges, about, by, signIn, selling, buying, sales, [counts], [allHomes, allPapers, allAbout, allBy], known, [lostMail], twins] = await Promise.all([
    prisma.sellerProperty.findMany({ orderBy: { createdAt: "desc" }, select: homeSelect, take: HOMES, where: { ownerUserId: id } }),
    homeStatuses(id),
    profile ? prisma.verificationDocument.findMany({
      orderBy: [{ uploadedAt: "desc" }, { id: "desc" }], select: { ...paperSelect, documentType: true }, take: PAPERS, where: ofBuyer,
    }) : [],
    profile ? prisma.buyerBadge.findMany({
      orderBy: { badgeType: "asc" }, select: { badgeType: true, coversBudget: true, evidenceDocument: { select: sentSelect }, expiresAt: true, id: true, isTest: true },
      where: { buyerProfileId: profile.id, status: "ACTIVE", ...(testingMode() ? {} : { isTest: false }), OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    }) : [],
    prisma.messageReport.findMany({ ...newest, where: aboutThem }),
    prisma.messageReport.findMany({ ...newest, where: byThem }),
    openSignIn(id),
    unfinishedDeals(prisma, { sellerId: id }),
    profile ? unfinishedDeals(prisma, { buyerProfileId: profile.id }) : [],
    // Only with the buyer of the home, as its seller said. Its other chats ended without a sale.
    prisma.loiNegotiation.findMany({ select: { inviteId: true }, where: { invite: { endReason: "HOME_ARCHIVED" }, OR: [{ buyerUserId: id }, { sellerUserId: id }], outcomeByUserId: { equals: prisma.loiNegotiation.fields.sellerUserId }, saleClosedAt: { not: null } } }),
    prisma.$queryRaw<[{ answered: number; got: number; sent: number; taken: number }]>`
      SELECT count(*) FILTER (WHERE "sellerId" = ${id}::uuid)::integer AS sent,
        count(*) FILTER (WHERE "sellerId" = ${id}::uuid AND ("acceptedAt" IS NOT NULL OR "endReason" = 'DECLINED'))::integer AS answered,
        count(*) FILTER (WHERE "buyerProfileId" = ${profile?.id ?? null})::integer AS got,
        count(*) FILTER (WHERE "buyerProfileId" = ${profile?.id ?? null} AND ("acceptedAt" IS NOT NULL OR "endReason" = 'DECLINED'))::integer AS taken
      FROM public."Invite" WHERE "sellerId" = ${id}::uuid OR "buyerProfileId" = ${profile?.id ?? null}`,
    Promise.all([
      prisma.sellerProperty.count({ where: { ownerUserId: id } }), prisma.verificationDocument.count({ where: ofBuyer }),
      prisma.messageReport.count({ where: aboutThem }), prisma.messageReport.count({ where: byThem }),
    ]),
    knownAbout(id, adminId),
    failedMail(1, id),
    sameNames(prisma, id),
  ]);
  const unfinished = [...new Set([...selling, ...buying])];
  const going = [...new Set([...unfinished, ...sales.map(({ inviteId }) => inviteId)])];
  const [deals, found, idCheck, mine, isCodeSet] = await Promise.all([
    openDeals(id, going, DEALS), findDeals(prisma, unfinished), idCheckOf(id), hasStripe() ? planOf(prisma, id) : null, row.roles.includes("ADMIN") && hasLoginCode(id),
  ]);
  const countOf = (ids: string[]) => countDeals(found.filter(({ inviteId }) => ids.includes(inviteId)));
  const admin = row.roles.includes("ADMIN");
  const facts = profile && buyerFacts(profile);
  const changedAt = profile?.hiddenAt && profile.lastRefreshedAt > profile.hiddenAt ? profile.lastRefreshedAt : null;
  const reportOf = (one: (typeof about)[number], other: { email: string; name: string | null }): AboutReport => ({
    at: one.createdAt.toISOString(), category: reportLabel(one), href: `/admin/reports/${one.id}`, id: one.id, other: accountName(other),
    outcome: one.resolution, state: one.status === "ACTIONED" ? "ACTED" : one.status === "DISMISSED" ? "DISMISSED" : "OPEN",
  });
  return {
    admin,
    adminFromTesting: admin && !testingMode() && await hasRoleFromTesting(id),
    hasLoginCode: isCodeSet,
    buyer: facts && {
      badges: await Promise.all(badges.map(async ({ badgeType, coversBudget, evidenceDocument, expiresAt, id: badgeId, isTest }) => ({
        again: await canGoBack(prisma, evidenceDocument), covers: numberOf(coversBudget), id: badgeId, isTest, type: badgeType, until: expiresAt?.toISOString() ?? null,
      }))),
      facts,
      hidden: profile.hiddenAt && {
        ...stepOf(profile.hiddenAt, profile.hiddenBy, profile.hiddenReason), changedAt: changedAt && changedAt.toISOString(),
        changes: changedAt && profileChanges(profile.hiddenAs, profileWords(facts)),
      },
      invites: { answered: counts.taken, got: counts.got },
      papers: {
        list: papers.map((paper) => ({ ...paperOf(paper), href: `/admin/documents/${paper.id}`, label: documentRule(paper.documentType)!.label })), more: allPapers - papers.length,
      },
      profileId: profile.id,
      seen: profileState(profile),
      status: profile.status,
      unfinished: countOf(buying),
    },
    deals: { list: deals, more: Math.max(0, going.length - DEALS) },
    email: row.email,
    idCheck,
    joinedAt: row.createdAt.toISOString(),
    known,
    lastActiveAt: row.lastActiveAt?.toISOString() ?? null,
    lostMail: lostMail ?? null,
    mine: id === adminId && isWatched,
    name: row.name ?? "",
    person: accountPerson(row),
    reports: {
      about: { list: about.map((one) => reportOf(one, one.reporter)), more: allAbout - about.length },
      by: { list: by.map((one) => reportOf(one, one.reportedUser)), more: allBy - by.length },
    },
    roles: row.roles,
    seen: personState(row),
    seller: row.roles.includes("SELLER") ? {
      access: { ...stepOf(access?.reviewedAt ?? null, access?.reviewedBy ?? null, access?.reason ?? null), status: access?.status ?? "PENDING" },
      homes: {
        list: homes.flatMap((home) => {
          const status = statuses.get(home.id);
          return status ? [{ facts: homeFacts(home), href: `/admin/homes/${home.id}`, status }] : [];
        }),
        more: allHomes - homes.length,
      },
      invites: { answered: counts.answered, sent: counts.sent },
      plan: mine && planText(mine),
      seen: sellerState(access),
      since: access?.status === "PENDING" && (access.reviewedAt || [...statuses.values()].some(({ kind }) => kind === "READY")) ? access.updatedAt.toISOString() : null,
      unfinished: countOf(selling),
    } : null,
    signIn,
    isDeleted: row.erasedAt !== null,
    suspended: row.status === "SUSPENDED" ? stepOf(row.suspendedAt, row.suspendedBy, row.suspendedReason) : null,
    twins: twins.map(({ email, id: twinId, shut }) => ({ email, href: `/admin/people/${twinId}`, shut })),
    unfinished: countDeals(found),
  };
}
