import { prisma, type Prisma } from "@liber/db";
import { uuid } from "@liber/validators";
import { profileChanges, profileWords, type ProfileChange } from "../../lib/admin-profile";
import type { DealCount } from "../../lib/admin-text";
import type { BuyerFacts } from "../../lib/buyer-facts";
import { CLOSED } from "../account/door";
import { buyerFacts, buyerSelect } from "../buyers/facts";
import { dealNames, findDeals, unfinishedDeals } from "../deals/deals";
import { personSelect } from "../people";
import { isForOthers } from "./decided";
import { factsAbout, knownAbout } from "./known";
import { accountName, accountPerson, type AccountPerson } from "./names";
import { countDeals } from "./open-deals";
import { reportLabel, reportState, showsAgain } from "./reports";

type Status = Prisma.MessageReportGetPayload<{ select: { status: true } }>["status"];

/** One message of the excerpt that the database kept when it was reported. */
export type ReportLine = { at: string; body: string; by: "REPORTED" | "REPORTER"; id: string; reported: boolean };
type Side = "Buyer" | "Seller";
/** Which admin decided it, and the words they left. */
type Decided = { at: string; by: string; words: string | null };
/** What a report about a message kept of the chat. Admins see nothing else of it. */
type Chat = {
  /** Whether it is still open or on hold, so that it could be ended. */
  canEnd: boolean;
  /** How many messages the two of them wrote before the first one kept. */
  earlierMessages: number;
  /** What the two of them talk about. */
  home: { href: string; name: string };
  lines: ReportLine[];
};
/** A buyer's page as it is, and what of it was different when it was reported. */
type BuyerPage = {
  changes: ProfileChange[];
  facts: BuyerFacts;
  /** What goes on hold when the profile is hidden. */
  unfinished: DealCount;
};
export type ReportCase = {
  category: string;
  /** What it is about: a message in a chat, or else a buyer's page. */
  chat: Chat | null;
  decided: Decided | null;
  /** What the reporter wrote about it. */
  details: string | null;
  /** Other reports about the same person, newest first, and how many there are besides. */
  earlier: { list: { at: string; by: string; category: string; decided: Decided | null; href: string; id: string; status: Status }[]; more: number };
  /** What LiberDoor has checked about the person, see factsAbout(). */
  facts: string[];
  /** The message is hidden from both of them, or the profile from sellers. */
  hidden: boolean;
  /** It is the admin who asks that reported it, and there is another one to decide it. */
  mine: boolean;
  page: BuyerPage | null;
  reported: AccountPerson & { side: Side; since: string; /** By themselves. An admin can still suspend them. */ closed: boolean; suspended: boolean; suspendedBefore: boolean };
  reporter: AccountPerson & { side: Side };
  seen: string;
  /** What shows again when it is dismissed. */
  showsAgain: ReturnType<typeof showsAgain>;
  since: string;
  status: Status;
  /** What suspending the person would end. */
  unfinished: DealCount;
};

const EARLIER = 10;
type Reviewed = { resolution: string | null; reviewedAt: Date | null; reviewedBy: { email: string; name: string | null } | null };
const decidedOf = ({ resolution, reviewedAt, reviewedBy }: Reviewed): Decided | null =>
  (reviewedBy && reviewedAt ? { at: reviewedAt.toISOString(), by: accountName(reviewedBy), words: resolution } : null);

/**
 * A report with what was kept as evidence. Admins see this excerpt and nothing else of a chat. The caller has checked
 * that it is an admin who asks. For the admin it is about there is no such report while another one can decide it.
 */
export async function reportCase(id: string, adminId: string): Promise<ReportCase | null> {
  if (!uuid.safeParse(id).success) return null;
  const row = await prisma.messageReport.findUnique({
    select: {
      buyerProfile: { select: { ...buyerSelect, hiddenAt: true } }, buyerProfileId: true, category: true, conversation: { select: { inviteId: true } }, createdAt: true,
      details: true, evidenceBodySnapshot: true, evidenceContext: true,
      message: { select: { createdAt: true, id: true, moderationStatus: true } }, reportedUserId: true, reporter: { select: personSelect }, resolution: true, reviewedAt: true,
      reportedUser: { select: { ...personSelect, buyerProfile: { select: { id: true } }, createdAt: true, status: true, suspendedReason: true } }, reviewedBy: { select: personSelect }, status: true,
    },
    where: { id },
  });
  if (!row || await isForOthers(adminId, row.reportedUserId)) return null;
  const { buyerProfile: profile, conversation, message, reportedUser: person } = row;
  const talk = conversation ? [conversation.inviteId] : [];
  const others = { id: { not: id }, reportedUserId: row.reportedUserId };
  const [[deal], names, earlier, reports, selling, buying, known, mine] = await Promise.all([
    findDeals(prisma, talk),
    dealNames(prisma, talk),
    prisma.messageReport.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        buyerProfileId: true, category: true, createdAt: true, id: true, reporter: { select: personSelect }, resolution: true, reviewedAt: true,
        reviewedBy: { select: personSelect }, status: true,
      },
      take: EARLIER, where: others,
    }),
    prisma.messageReport.count({ where: others }),
    unfinishedDeals(prisma, { sellerId: person.id }),
    person.buyerProfile ? unfinishedDeals(prisma, { buyerProfileId: person.buyerProfile.id }) : [],
    knownAbout(person.id, adminId),
    isForOthers(adminId, row.reporter.id, prisma, person.id),
  ]);
  const deals = await findDeals(prisma, [...new Set([...selling, ...buying])]);
  const about = conversation && names.get(conversation.inviteId)!;
  // Only sellers report a page.
  const sideOf = (userId: string): Side => (userId === (about ? about.sellerId : row.reporter.id) ? "Seller" : "Buyer");
  const facts = profile && buyerFacts(profile);
  const held: string[] = buying;
  const seen = reportState(row);
  const side = sideOf(person.id);
  return {
    category: reportLabel(row),
    chat: about && message && {
      canEnd: deal !== undefined && deal.phase !== "ENDED",
      home: { href: `/admin/homes/${about.propertyId}`, name: about.home },
      ...excerptOf(row.evidenceContext, { at: message.createdAt.toISOString(), body: row.evidenceBodySnapshot ?? "", by: "REPORTED", id: message.id, reported: true }),
    },
    decided: decidedOf(row),
    details: row.details,
    earlier: {
      list: earlier.map((one) => ({
        at: one.createdAt.toISOString(), by: accountName(one.reporter), category: reportLabel(one), decided: decidedOf(one), href: `/admin/reports/${one.id}`,
        id: one.id, status: one.status,
      })),
      more: reports - earlier.length,
    },
    facts: await factsAbout(person.id, side),
    hidden: message ? message.moderationStatus === "REDACTED" : Boolean(profile?.hiddenAt),
    mine,
    page: facts && {
      changes: profileChanges(row.evidenceContext, profileWords(facts)) ?? [], facts, unfinished: countDeals(deals.filter(({ inviteId }) => held.includes(inviteId))),
    },
    reported: {
      ...accountPerson(person), side, since: person.createdAt.toISOString(), closed: person.suspendedReason === CLOSED, suspended: person.status === "SUSPENDED" && person.suspendedReason !== CLOSED, suspendedBefore: known.suspendedBefore,
    },
    reporter: { ...accountPerson(row.reporter), side: sideOf(row.reporter.id) },
    seen,
    showsAgain: showsAgain(row, seen),
    since: row.createdAt.toISOString(),
    status: row.status,
    unfinished: countDeals(deals),
  };
}

/** What LiberDoor wrote into a chat by itself is left out: the excerpt does not keep what it was about. */
const SENDERS: Record<string, ReportLine["by"]> = { REPORTED_USER: "REPORTED", REPORTER: "REPORTER" };

/** The database writes the excerpt. Whatever is not as expected is left out, and the reported message is always there. */
function excerptOf(context: unknown, reported: ReportLine): Pick<Chat, "earlierMessages" | "lines"> {
  const { earlierMessages, surroundingMessages: around } = (context ?? {}) as { earlierMessages?: unknown; surroundingMessages?: unknown };
  const lines = (Array.isArray(around) ? around : []).flatMap((one: Record<string, unknown> | null): ReportLine[] => {
    const by = SENDERS[String(one?.sender)];
    if (!one || !by || typeof one.body !== "string" || !one.body || typeof one.createdAt !== "string" || typeof one.messageId !== "string") return [];
    // The database keeps its own times without a zone. They are UTC.
    return [{ at: new Date(`${one.createdAt.replace(/Z$/, "")}Z`).toISOString(), body: one.body, by, id: one.messageId, reported: one.messageId === reported.id }];
  });
  return { earlierMessages: typeof earlierMessages === "number" ? earlierMessages : 0, lines: lines.some((line) => line.reported) ? lines : [...lines, reported] };
}
