import { createHash, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { prisma, Prisma } from "@liber/db";
import { safeInternalPath } from "../../lib/redirect";
import type { Tx } from "../core/db";
import { summarizeError } from "../error-summary";
import { MAIL_KINDS, mailOf, NOTICES } from "./catalogue";
import { deliver, isMadeUp, mailSender, type Delivery } from "./sender";
import { composeMail, type Told } from "./template";
import { isStillTrue } from "./wanted";

/** Resend takes two mails a second. */
const PAUSE_MS = 600;
/** One mail can take this long; nothing new is begun when less is left. */
const SLOWEST_MS = 12_000;
/** After so many in a row that did not go through, it is not the mails. */
const STOP_AFTER = 3;
/** Minutes to wait after the first attempt, the second, and so on. The last one repeats. */
const GAPS = [1, 5, 15, 60, 180, 360];
/** What one person would be told within so many minutes, and may switch off together, is one mail. */
const TOGETHER_MINUTES = 5;

/** When a mail was first meant to go out. Later attempts move nextAttemptAt, but not this. */
export const DUE = Prisma.sql`coalesce((mail.data->>'due')::timestamptz, mail."createdAt" AT TIME ZONE 'UTC')`;
/** After this the news is old, and nobody wants it any more. */
const TOO_OLD = Prisma.sql`(${DUE} < statement_timestamp() - interval '2 days')`;
const FREE = { leaseUntil: null, lockedAt: null, workerId: null };

/** What the queries have to know of the catalogue: which kinds come first or last, and which belong to the same switch. */
const kinds = (of: (mail: NonNullable<ReturnType<typeof mailOf>>) => number | string | undefined) =>
  JSON.stringify(Object.fromEntries(MAIL_KINDS.map((kind) => [kind, of(mailOf(kind)!)])));
const RANK = Prisma.sql`coalesce((${kinds(({ rank }) => (rank === "first" ? -1 : rank === "last" ? 1 : 0))}::jsonb->>mail.kind)::integer, 0)`;
const SWITCHES = kinds(({ always, preference }) => (always ? undefined : preference));

type Waiting = Told & {
  active: boolean; attempts: number; due: Date; email: string | null; id: string; lastError: string | null; subjectId: string;
  /** What became of its line in the bell. */
  told: "read" | "unread" | null;
  tooOld: boolean; wishes: Record<string, unknown> | null; worded: boolean;
};

/**
 * Sends what is due: what is urgent first, then what has waited longest. Each mail is marked as this worker's, looked at
 * once more and only then handed over, so nothing waits for Resend with a lock. Should this stop in between, the lease
 * ends and another run sends the same again under the same key, which Resend takes for the same mail.
 */
export async function sendMail(deadline: number, { pause = PAUSE_MS, send = deliver, sender = mailSender() } = {}) {
  const worker = randomUUID();
  const did = { delayed: 0, failed: 0, "not needed": 0, sent: 0 };
  const reaches = (email: string) => sender.kind !== "RESEND" || !isMadeUp(email);
  let broken: unknown;
  let failures = 0;
  while (Date.now() < deadline - SLOWEST_MS) {
    const taken = await take(worker, sender.kind !== "MISSING");
    if (!taken.length) break;
    const wanted: Waiting[] = [];
    for (const mail of taken) {
      try {
        const end = await endOf(mail, reaches);
        if (end) await settle([mail], worker, end);
        else wanted.push(mail);
        if (end) did[end.status === "FAILED" ? "failed" : "not needed"] += 1;
      } catch (error) {
        // One that cannot be checked, such as an odd id, holds up nobody else.
        broken ??= error;
        const { message } = summarizeError(error);
        await (mail.tooOld ? settle([mail], worker, givenUp(message)) : record([mail], worker, { reason: message, state: "FAILED" }));
        did[mail.tooOld ? "failed" : "delayed"] += 1;
      }
    }
    const [first, ...others] = wanted;
    if (!first || sender.kind === "MISSING") continue;
    const pauseOver = sleep(sender.kind === "RESEND" ? pause : 0);
    const once = createHash("sha256").update(wanted.map(({ due, id }) => `${id}:${due.getTime()}`).join()).digest("hex");
    const delivery = await attempt(() => send(sender, composeMail([first, ...others], { origin: sender.origin, replyTo: sender.replyTo, to: first.email! }), once));
    await record(wanted, worker, delivery);
    did[delivery.state === "SENT" ? "sent" : delivery.state === "REFUSED" ? "failed" : "delayed"] += 1;
    if (delivery.state === "BUSY") break;
    failures = delivery.state === "SENT" ? 0 : failures + 1;
    if (delivery.state === "BLOCKED" || (delivery.state !== "SENT" && failures === STOP_AFTER)) throw new Error(delivery.reason);
    await pauseOver;
  }
  if (broken) throw broken;
  return did;
}

/**
 * The next mail to send, with whatever goes into it, all of it marked as this worker's. What was tried together is taken
 * together again, so that a second attempt is the same mail. Without a sender only what is too old is taken.
 */
function take(worker: string, sending: boolean) {
  const now = Prisma.sql`(statement_timestamp() AT TIME ZONE 'UTC')`;
  const usable = Prisma.sql`(${sending} OR ${TOO_OLD})`;
  return prisma.$queryRaw<Waiting[]>`
    WITH first AS (
      SELECT mail.* FROM public."EmailOutbox" mail
      WHERE ((mail.status = 'PENDING' AND mail."nextAttemptAt" <= ${now}) OR (mail.status = 'SENDING' AND mail."leaseUntil" < ${now})) AND ${usable}
      ORDER BY ${RANK}, mail."nextAttemptAt", mail.id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED
    ), together AS (
      SELECT mail.id FROM public."EmailOutbox" mail JOIN first ON mail.id = first.id OR (
        mail."userId" = first."userId" AND (${SWITCHES}::jsonb->>mail.kind) = (${SWITCHES}::jsonb->>first.kind) AND mail.status = first.status AND mail.attempts = first.attempts
        AND CASE WHEN first.status = 'SENDING' THEN mail."workerId" = first."workerId" AND mail."lockedAt" = first."lockedAt"
          WHEN first.attempts > 0 THEN mail."nextAttemptAt" = first."nextAttemptAt"
          ELSE mail."nextAttemptAt" <= ${now} + make_interval(mins => ${TOGETHER_MINUTES}::integer) END
        AND ${usable})
      ORDER BY mail.id = first.id DESC, mail."nextAttemptAt" LIMIT 100 FOR NO KEY UPDATE OF mail SKIP LOCKED
    ), mail AS (
      UPDATE public."EmailOutbox" mail SET status = 'SENDING', attempts = mail.attempts + 1, "workerId" = ${worker}, "lockedAt" = ${now}, "leaseUntil" = ${now} + interval '2 minutes', "updatedAt" = ${now}
      FROM together WHERE mail.id = together.id RETURNING mail.*
    )
    SELECT mail.id, mail.kind, mail."userId"::text, coalesce(mail."subjectId", '') AS "subjectId", mail.attempts, mail."lastError", mail."createdAt", ${DUE} AS due, ${TOO_OLD} AS "tooOld",
      mail.data->>'href' AS href, mail.data->>'subject' AS subject, coalesce(mail.data->>'text', '') AS text, mail.data->>'subject' IS NOT NULL AS worded,
      person.email, coalesce(person.status = 'ACTIVE', false) AS active, to_jsonb(wishes) AS wishes,
      (SELECT CASE WHEN line."readAt" IS NULL THEN 'unread' ELSE 'read' END FROM public."Notification" line
        WHERE line."userId" = mail."userId" AND line."eventKey" = mail.data->>'eventKey') AS told
    FROM mail
    LEFT JOIN public."User" person ON person.id = mail."userId"
    LEFT JOIN public."NotificationPreference" wishes ON wishes."userId" = mail."userId"
    ORDER BY ${RANK}, due, mail.id`;
}

type End = { lastError: string; status: "CANCELLED" | "FAILED" };
const givenUp = (reason: string | null): End => ({ lastError: `Given up after two days. ${reason ?? ""}`.trim(), status: "FAILED" });

/** Why this mail will never go out, or null when it should now. */
async function endOf(mail: Waiting, reaches: (email: string) => boolean): Promise<End | null> {
  const reason = await whyNot(mail, reaches);
  if (reason) return { lastError: reason, status: "CANCELLED" };
  if (!safeInternalPath(mail.href, "")) throw new Error("A mail may only lead to LiberDoor.");
  if (!mail.tooOld) return null;
  // Only what was tried is worth an admin's look. The rest just waited while nothing could be sent, and is old news.
  return mail.attempts > 1 ? givenUp(mail.lastError) : { lastError: "Nothing could be sent for two days.", status: "CANCELLED" };
}

/** Why nobody needs this mail (any more), or null. */
async function whyNot(mail: Waiting, reaches: (email: string) => boolean) {
  const definition = mailOf(mail.kind);
  if (!definition || !mail.worded) return "LiberDoor does not send this anymore.";
  if (!mail.email) return "The account is gone.";
  const inBell = Object.hasOwn(NOTICES, mail.kind);
  // Whoever is suspended can open nothing, and every line in the bell leads somewhere.
  if (!mail.active && (inBell || !definition.always)) return "The account is suspended.";
  if (!definition.always && mail.wishes?.[definition.preference] === false) return "They turned these emails off.";
  if (mail.told === "read") return "They saw it on LiberDoor first.";
  if (!mail.told && inBell) return "Something newer took its place.";
  if (!reaches(mail.email)) return "It is a test account.";
  if (!await isStillTrue(prisma, mail)) return "It was no longer true.";
  return definition.daily && await hadToday(mail) ? "They had the same mail today." : null;
}

/** A price that goes up and down all afternoon is one mail for each, however often it moves. */
async function hadToday({ href, kind, text, userId }: Waiting) {
  const [{ yes }] = await prisma.$queryRaw<{ yes: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM public."EmailOutbox" sent WHERE sent."userId" = ${userId}::uuid AND sent.kind = ${kind} AND sent.status = 'SENT'
      AND sent."sentAt" > timezone('utc', now()) - interval '1 day' AND sent.data->>'href' = ${href} AND coalesce(sent.data->>'text', '') = ${text}) AS yes`;
  return yes;
}

/** A mail that cannot even be written must not hold up the others. */
async function attempt(send: () => Promise<Delivery>): Promise<Delivery> {
  try {
    return await send();
  } catch (error) {
    return { reason: summarizeError(error).message, state: "FAILED" };
  }
}

/** What came of an attempt, for everything that was in the mail. */
function record(mails: Waiting[], worker: string, delivery: Delivery) {
  const now = new Date();
  const { attempts } = mails[0]!;
  return settle(mails, worker, delivery.state === "SENT"
    ? { lastError: null, providerMessageId: delivery.id, sentAt: now, status: "SENT" }
    : delivery.state === "REFUSED"
      ? { lastError: delivery.reason, status: "FAILED" }
      : delivery.state === "FAILED"
        ? { lastError: delivery.reason, nextAttemptAt: new Date(now.getTime() + GAPS[Math.min(attempts, GAPS.length) - 1]! * 60_000), status: "PENDING" }
        // Not this mail's fault, so it does not count as an attempt, and the next run begins with it.
        : { attempts: attempts - 1, lastError: delivery.reason, status: "PENDING" });
}

/** Only as long as the mails are still this worker's: after a lost lease somebody else has them. */
const settle = (mails: Waiting[], worker: string, change: Prisma.EmailOutboxUncheckedUpdateManyInput) =>
  prisma.emailOutbox.updateMany({ data: { ...FREE, ...change }, where: { id: { in: mails.map(({ id }) => id) }, status: "SENDING", workerId: worker } });

/** Mail that was given up gets its two days again: one, or all of it. Whether it is still wanted is decided as always. */
export async function sendAgain(tx: Tx, id?: string) {
  return tx.$executeRaw`
    UPDATE public."EmailOutbox" SET status = 'PENDING', attempts = 0, "lastError" = NULL, "nextAttemptAt" = timezone('utc', now()), "updatedAt" = timezone('utc', now()),
      data = data || jsonb_build_object('due', now())
    WHERE status = 'FAILED' AND ${id ? Prisma.sql`id = ${id}` : Prisma.sql`true`}`;
}
