import { prisma, Prisma } from "@liber/db";
import { countOf, listOf } from "../../lib/format";
import { supportEmail } from "../account/support";
import { DUE } from "./outbox";
import { mailSender } from "./sender";

const TODAY = Prisma.sql`(date_trunc('day', now() AT TIME ZONE 'America/Los_Angeles') AT TIME ZONE 'America/Los_Angeles' AT TIME ZONE 'UTC')`;
/** Mail that still waits so long after its time is late: the sender does not answer, or there is too much of it. */
const LATE = Prisma.sql`(mail.status IN ('PENDING', 'SENDING') AND ${DUE} < now() - interval '15 minutes')`;

/** What is wrong, in words for an admin, and where to go when LiberDoor itself has no button for it. */
export type Trouble = { text: string; todo?: string };
/** Also for somebody who has never been there. */
export const IN_SETTINGS = "To set it, go to vercel.com, open the project, then Settings and Environment Variables. Redeploy afterwards.";

export type MailHealth = Awaited<ReturnType<typeof mailHealth>>;

/** The queue in numbers, whether anything can be sent at all, whether anybody reads the answers, and what is wrong. */
export async function mailHealth(sender = mailSender()) {
  const [counts] = await prisma.$queryRaw<{ failed: number; failedLately: number; late: number; reason: string | null; sentToday: number; waiting: number }[]>`
    SELECT count(*) FILTER (WHERE mail.status IN ('PENDING', 'SENDING'))::integer AS waiting,
      count(*) FILTER (WHERE ${LATE})::integer AS late,
      (array_agg(mail."lastError" ORDER BY mail."updatedAt" DESC) FILTER (WHERE ${LATE} AND mail."lastError" IS NOT NULL))[1] AS reason,
      count(DISTINCT coalesce(mail."providerMessageId", mail.id)) FILTER (WHERE mail.status = 'SENT' AND mail."sentAt" >= ${TODAY})::integer AS "sentToday",
      count(*) FILTER (WHERE mail.status = 'FAILED')::integer AS failed,
      count(*) FILTER (WHERE mail.status = 'FAILED' AND mail."updatedAt" > timezone('utc', now()) - interval '4 days')::integer AS "failedLately"
    FROM public."EmailOutbox" mail`;
  const missing = sender.kind === "MISSING" ? sender.missing : [];
  const troubles: Trouble[] = missing.length
    ? [{
      text: "No email is sent. Nobody hears of an invite, an answer or a deadline unless they come back.",
      todo: `${listOf(missing)} ${missing.length === 1 ? "is" : "are"} not set. ${missing.length === 1 ? IN_SETTINGS : IN_SETTINGS.replace("it", "them")}`,
    }]
    : counts.late ? [{ text: [`${countOf(counts.late, "email")} ${counts.late === 1 ? "is" : "are"} late.`, counts.reason].filter(Boolean).join(" ") }] : [];
  // Also what failed over a long weekend.
  if (counts.failedLately) {
    troubles.push({ text: `${countOf(counts.failedLately, "email")} could not be sent in the last 4 days.`, todo: missing.length ? undefined : "Look below who missed what, and send it again." });
  }
  return { ...counts, answered: supportEmail() !== null, from: sender.kind === "RESEND" ? sender.from : null, missing, pretending: sender.kind === "PRETEND", troubles };
}

export type FailedMail = { at: string; id: string; person: { id: string; name: string } | null; reason: string; subject: string };

/** The mails that will not be tried again by themselves, newest first, of everybody or of one person. */
export async function failedMail(take = 50, userId?: string): Promise<FailedMail[]> {
  const rows = await prisma.emailOutbox.findMany({
    orderBy: { updatedAt: "desc" },
    select: { data: true, id: true, lastError: true, updatedAt: true, user: { select: { email: true, id: true, name: true } } },
    take,
    where: { status: "FAILED", userId },
  });
  return rows.map(({ data, id, lastError, updatedAt, user }) => ({
    at: updatedAt.toISOString(),
    id,
    person: user && { id: user.id, name: user.name || user.email },
    reason: lastError ?? "",
    subject: (data as { subject?: string }).subject ?? "An email LiberDoor no longer sends",
  }));
}
