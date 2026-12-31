import { Prisma } from "@liber/db";
import { labelOf, PROFILE_REPORT_REASONS, reasonText, REPORT_DISMISSALS, REPORT_REASONS, stepReasons, type ReportStep } from "@liber/validators";
import { audit } from "../audit";
import { inTransaction, type Tx } from "../core/db";
import { conflict, invalid, notFound } from "../core/errors";
import { endDeals } from "../deals/deals";
import { homeFromSnapshot } from "../homes/facts";
import { notify } from "../notify/notify";
import { personSelect } from "../people";
import { testingMode } from "../testing-mode";
import { hideProfileIn, profileState, showProfileIn, suspendPersonIn } from "./accounts";
import { changedMeanwhile, decidedAlready, isForOthers, ownCase, partsOf, stateOf } from "./decided";
import { accountName } from "./names";
import { roleFromTesting } from "./test-admins";
import { URGENT_REPORTS } from "./waiting";

type Case = { reportId: string; seen: string };

/** What is wrong, in the words whoever reported it chose from: other ones for a message than for a buyer's page. */
export const reportLabel = ({ buyerProfileId, category }: { buyerProfileId: string | null; category: string }) =>
  labelOf(buyerProfileId ? PROFILE_REPORT_REASONS : REPORT_REASONS, category);

/**
 * An urgent report that has just been written goes to every admin who can decide it at once. Whoever is only an admin because
 * of testing mode is not told: then everybody is one.
 */
export async function tellOfReport(tx: Tx, id: string) {
  const report = await tx.messageReport.findUniqueOrThrow({ select: { buyerProfileId: true, category: true, reportedUserId: true, reporterUserId: true }, where: { id } });
  if (!URGENT_REPORTS.includes(report.category)) return;
  const admins = await tx.$queryRaw<{ id: string }[]>`
    SELECT admin.id::text AS id FROM public."User" admin
    WHERE 'ADMIN' = ANY (admin.roles) AND admin.status = 'ACTIVE' AND admin.id <> ${report.reporterUserId}::uuid AND NOT (${testingMode()} AND ${roleFromTesting(Prisma.sql`admin.id`)})
    ORDER BY admin.id`;
  for (const { id: adminId } of admins) {
    if (!await isForOthers(adminId, report.reportedUserId, tx)) await notify(tx, "ADMIN_REPORT", adminId, { category: reportLabel(report), reportId: id });
  }
}

type Reviewed = {
  buyerProfile: Parameters<typeof profileState>[0] | null; message: { moderationStatus: string } | null; reviewedAt: Date | null; status: string;
};
/** The last part is about what was reported: whether the message is hidden, or how the profile is, which has two parts itself. */
export const reportState = ({ buyerProfile, message, reviewedAt, status }: Reviewed) =>
  stateOf(status, reviewedAt, message ? message.moderationStatus : buyerProfile && profileState(buyerProfile));

/** What dismissing it shows again: the message, or the profile when it was this decision that hid it. The one of somebody suspended stays as it is. */
export function showsAgain({ message, reportedUser }: { message: object | null; reportedUser: { status: string } }, seen: string) {
  const [, decidedAt, hidden] = partsOf(seen);
  if (message) return hidden === "REDACTED" ? "message" : null;
  return hidden !== "-" && hidden === decidedAt && reportedUser.status === "ACTIVE" ? "profile" : null;
}

const reportSelect = {
  buyerProfile: { select: { hiddenAt: true, hiddenBy: { select: personSelect }, id: true, lastRefreshedAt: true } }, category: true,
  conversation: { select: { id: true, invite: { select: { propertyId: true } }, inviteId: true, propertySnapshot: true } }, id: true, message: { select: { id: true, moderationStatus: true } },
  reportedUser: { select: { ...personSelect, status: true } }, reportedUserId: true, reporterUserId: true, resolution: true, reviewedAt: true,
  reviewedBy: { select: personSelect }, status: true,
} as const satisfies Prisma.MessageReportSelect;
type Report = Prisma.MessageReportGetPayload<{ select: typeof reportSelect }>;

type Decision = { resolution: string; status: "ACTIONED" | "DISMISSED" };
const isOwn = (actorId: string, { resolution, status }: Decision) => (report: Report) =>
  report.reviewedBy?.id === actorId && report.status === status && report.resolution === resolution;

/**
 * One decision about a report after the other. Its own row stays free until it changes, because acting on it also locks
 * an account, a chat or a profile, and everybody else locks those first. `done`: it is already what this admin asks for.
 */
async function lockReport(tx: Tx, actorId: string, { reportId, seen }: Case, isDone: (report: Report) => boolean) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`report:${reportId}`}, 0)) IS NULL AS done`;
  const report = await tx.messageReport.findUnique({ select: reportSelect, where: { id: reportId } });
  if (!report) throw notFound();
  if (await isForOthers(actorId, report.reportedUserId, tx)) throw invalid("This report is about you. Another admin decides it.");
  if (await isForOthers(actorId, report.reporterUserId, tx, report.reportedUserId)) throw ownCase();
  if (reportState(report) === seen) return { done: false, report };
  if (isDone(report)) return { done: true, report };
  if (!seen.startsWith(`${stateOf(report.status, report.reviewedAt)}~`)) throw decidedAlready("decided this report", report.reviewedBy, actorId);
  // Nobody has decided about the report since, but something is new about what it is about.
  const profile = report.buyerProfile;
  if (profile?.hiddenAt && stateOf(profile.hiddenAt) !== partsOf(seen)[2]) throw decidedAlready("hid this profile", profile.hiddenBy, actorId);
  throw changedMeanwhile();
}

const ABOUT_MONEY = ["FRAUD_OR_SCAM", "OFF_PLATFORM_PAYMENT_REQUEST"];

async function decide(tx: Tx, actorId: string, report: Report, { resolution, status }: Decision, now: Date) {
  await tx.messageReport.update({ data: { resolution, reviewedAt: now, reviewedByUserId: actorId, status }, select: { id: true }, where: { id: report.id } });
  // Whoever reported hears that somebody looked at it, and never what happened to the other person.
  await notify(tx, "REPORT_RESOLVED", report.reporterUserId, { money: ABOUT_MONEY.includes(report.category), reportId: report.id });
}

async function setHidden(tx: Tx, messageId: string, hidden: boolean) {
  await tx.message.update({ data: { moderationStatus: hidden ? "REDACTED" : "ALLOWED" }, select: { id: true }, where: { id: messageId } });
}

/** Nothing has to happen. What an earlier decision about it had hidden shows again. */
export async function dismissReport(actorId: string, { note, reason, ...input }: Case & { note?: string; reason: string }) {
  const words = reasonText(REPORT_DISMISSALS, reason, note);
  const asked = { resolution: words, status: "DISMISSED" } as const;
  return inTransaction(async (tx) => {
    const { done, report } = await lockReport(tx, actorId, input, isOwn(actorId, asked));
    const { buyerProfile: profile, message } = report;
    const shown = showsAgain(report, input.seen);
    const answer = { name: accountName(report.reportedUser), shown };
    if (done) return answer;
    if (shown && message) await setHidden(tx, message.id, false);
    if (shown && profile) await showProfileIn(tx, actorId, { buyerProfileId: profile.id, seen: profileState(profile) });
    await decide(tx, actorId, report, asked, new Date());
    await audit(tx, { action: "report.dismissed", actorId, details: { reason: words, shown }, target: { id: report.id, type: "report" } });
    return answer;
  });
}

/** What an admin did about it: "hid the message and ended the chat". Suspending somebody ends all of their chats. */
export function whatFor(steps: ReportStep[]) {
  const hid = steps.includes("HIDE") ? "hid the message" : steps.includes("HIDE_PROFILE") ? "hid the profile" : "";
  const more = steps.includes("SUSPEND") ? "suspended the person" : steps.includes("END") ? "ended the chat" : "";
  return [hid, more].filter(Boolean).join(" and ");
}

/** Takes the steps that were chosen, all or none. Whoever is suspended reads the reason, and so does whoever wrote a message or a profile that is hidden. */
export async function actOnReport(actorId: string, { note, reason, steps, ...input }: Case & { note?: string; reason: string; steps: ReportStep[] }) {
  const words = reasonText(stepReasons(steps), reason, note);
  const what = whatFor(steps);
  const asked = { resolution: `${what[0]!.toUpperCase()}${what.slice(1)}. ${words}`, status: "ACTIONED" } as const;
  return inTransaction(async (tx) => {
    const { done, report } = await lockReport(tx, actorId, input, isOwn(actorId, asked));
    const { buyerProfile: profile, conversation: chat, message, reportedUserId: person } = report;
    const answer = { name: accountName(report.reportedUser), person, what };
    if (done) return answer;
    if (steps.some((step) => step !== "SUSPEND" && (step === "HIDE_PROFILE") !== (profile !== null))) throw invalid("This step is for another kind of report.");
    if (steps.includes("HIDE") && message?.moderationStatus === "REDACTED") throw conflict("This message is hidden already. Choose another step.");
    const now = new Date();
    if (steps.includes("SUSPEND")) await suspendPersonIn(tx, actorId, { note, reason, userId: person });
    else if (steps.includes("END") && chat && !(await endDeals(tx, { actorId, inviteIds: [chat.inviteId], reason: "ADMIN" })).length) {
      throw conflict("This chat has ended already. Choose another step.");
    }
    if (steps.includes("HIDE") && chat && message) {
      await setHidden(tx, message.id, true);
      // Not that it was reported. Somebody who is suspended has nowhere to read it.
      if (!steps.includes("SUSPEND")) {
        // The home as it was in this chat: its address may be another one by now, which this person was never told.
        const home = homeFromSnapshot(chat.invite.propertyId, chat.propertySnapshot).name;
        await notify(tx, "MESSAGE_REMOVED", person, { conversationId: chat.id, decision: now.toISOString(), home, reason: words });
      }
    }
    // At the same moment as the decision: that is how showsAgain() knows it was this one.
    if (steps.includes("HIDE_PROFILE") && profile) await hideProfileIn(tx, actorId, { buyerProfileId: profile.id, note, reason, seen: profileState(profile) }, now);
    await decide(tx, actorId, report, asked, now);
    await audit(tx, { action: "report.acted", actorId, details: { reason: words, steps }, target: { id: report.id, type: "report" } });
    return answer;
  });
}

/** Undoes the hiding of a message and leaves the rest of the decision as it is. */
export async function showMessage(actorId: string, input: Case) {
  return inTransaction(async (tx) => {
    const { report: { id, message } } = await lockReport(tx, actorId, input, (report) => report.message?.moderationStatus !== "REDACTED");
    if (message?.moderationStatus !== "REDACTED") return; // whoever did it
    await setHidden(tx, message.id, false);
    await audit(tx, { action: "report.message_shown", actorId, target: { id, type: "report" } });
  });
}
