import { prisma } from "@liber/db";
import type { BUYER_DOCUMENTS } from "@liber/validators";
import { longestDay } from "../../lib/badge-review";
import type { BuyerBadge, BuyerFacts } from "../../lib/buyer-facts";
import { dayKey } from "../../lib/format";
import { isForOthers } from "../admin/decided";
import { knownAbout, type Known } from "../admin/known";
import { accountName, accountPerson, type AccountPerson } from "../admin/names";
import { activeBadges, buyerFacts, buyerSelect } from "../buyers/facts";
import { numberOf } from "../homes/facts";
import { personSelect } from "../people";
import { approvedOn, documentRule, documentState, newerPaper } from "./badges";
import { paperOf, paperSelect, type Paper } from "./paper";

export type DocumentCase = {
  /** The badge this very paper gives now: the last day it counts, as in <input type="date">, and the highest price. */
  badge: { covers: number | null; day: string } | null;
  /** Who decided last. An admin who ended its badge has decided too, and `paper.reason` says why. */
  decided: { at: string; by: string } | null;
  /** Other papers of the same kind, newest first, and how many there are besides. */
  earlier: { list: Paper[]; more: number };
  /** Since when the badge no longer counts that this paper gave before, and why, if it did not just run out. */
  ended: { at: string; reason: string | null } | null;
  /** The last day it can count, whatever it says itself. */
  longest: string;
  /** It belongs to the admin who asks, and there is another one to decide it. */
  mine: boolean;
  /** The buyer has sent another one since, so this one no longer matters. */
  newer: { href: string } | null;
  /** The badge of the same kind that an older paper gives. It ends when this one is approved. */
  older: BuyerBadge | null;
  owner: AccountPerson & { known: Known; since: string; suspended: boolean };
  paper: Paper;
  /** The buyer as sellers see them, with the wishes the paper has to fit. */
  profile: BuyerFacts;
  rule: (typeof BUYER_DOCUMENTS)[number];
  seen: string;
};

const EARLIER = 5;

/** A buyer's paper with everything an admin needs to decide it. The caller has checked that it is an admin who asks. */
export async function documentCase(id: string, adminId: string): Promise<DocumentCase | null> {
  const row = await prisma.verificationDocument.findUnique({
    select: {
      ...paperSelect, badgeEvidence: { orderBy: { createdAt: "desc" }, select: { coversBudget: true, createdAt: true, endedAt: true, endedReason: true, expiresAt: true, id: true, status: true } },
      buyerProfileId: true, documentType: true, reviewedBy: { select: personSelect }, buyerProfile: { select: buyerSelect },
      user: { select: { ...personSelect, createdAt: true, status: true } },
    },
    where: { id },
  });
  const rule = row && documentRule(row.documentType);
  if (!row?.buyerProfile || !rule) return null;
  const others = { buyerProfileId: row.buyerProfileId, documentType: row.documentType, id: { not: id }, reviewStatus: { not: "WITHDRAWN" } } as const;
  const [newer, earlier, count, known, mine] = await Promise.all([
    newerPaper(prisma, row),
    prisma.verificationDocument.findMany({ orderBy: [{ uploadedAt: "desc" }, { id: "desc" }], select: paperSelect, take: EARLIER, where: others }),
    prisma.verificationDocument.count({ where: others }),
    knownAbout(row.user.id, adminId),
    isForOthers(adminId, row.user.id),
  ]);
  const now = new Date();
  // It stops counting the minute it expires, also before the clock has written that down.
  const badge = row.badgeEvidence.find(({ expiresAt, status }) => status === "ACTIVE" && (!expiresAt || expiresAt > now));
  const last = badge ? undefined : row.badgeEvidence[0];
  const over = last && (last.endedAt ?? last.expiresAt);
  const profile = buyerFacts(row.buyerProfile);
  const longest = longestDay(approvedOn(row, now), rule);
  return {
    badge: badge ? { covers: numberOf(badge.coversBudget), day: badge.expiresAt ? dayKey(badge.expiresAt) : longest } : null,
    decided: row.reviewedBy && row.reviewedAt ? { at: row.reviewedAt.toISOString(), by: accountName(row.reviewedBy) } : null,
    earlier: { list: earlier.map(paperOf), more: count - earlier.length },
    ended: over ? { at: over.toISOString(), reason: last.status === "REVOKED" ? last.endedReason : null } : null,
    longest,
    mine,
    newer: newer && { href: `/admin/documents/${newer.id}` },
    older: badge ? null : activeBadges(row.buyerProfile.badges, null).find(({ type }) => type === rule.badge) ?? null,
    owner: { ...accountPerson(row.user), known, since: row.user.createdAt.toISOString(), suspended: row.user.status === "SUSPENDED" },
    paper: paperOf(row),
    profile,
    rule,
    seen: documentState(row),
  };
}
