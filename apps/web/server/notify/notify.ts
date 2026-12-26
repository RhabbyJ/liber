import type { Tx } from "../core/db";
import { mailOf, mailWords, NOTICES, REPLACES, type MailKind, type Notice, type NoticeData, type NoticeType } from "./catalogue";

/** The chat, the home, the saved search, the saved buyer or the row of the badge a line is about. Null: the account itself. */
function aboutOf(data: object) {
  const { buyerProfileId, conversationId, href, propertyId, searchId } = data as { buyerProfileId?: string; conversationId?: string; href?: string; propertyId?: string; searchId?: string };
  return conversationId ?? propertyId ?? searchId ?? buyerProfileId ?? href ?? null;
}

/**
 * Tells one person about one thing, in the bell and by mail where the catalogue has one. It belongs into the
 * transaction that made the thing true, so neither exists without the other; saying the same thing twice does nothing.
 * What it replaces goes from the bell as long as nobody has read it. The mail about that finds its line gone and is not sent.
 */
export async function notify<T extends NoticeType>(tx: Tx, type: T, userId: string, data: NoticeData<T>) {
  const notice = NOTICES[type] as unknown as Notice<NoticeData<T>>;
  const about = aboutOf(data);
  const eventKey = `${type}:${notice.subject(data)}`;
  const href = notice.href(data);
  const { count } = await tx.notification.createMany({
    data: { about, body: notice.body?.(data) ?? "", eventKey, href, title: notice.title(data), type, userId },
    skipDuplicates: true,
  });
  if (!count) return;
  const older = REPLACES[type];
  if (older) await tx.notification.deleteMany({ where: { about, eventKey: { not: eventKey }, readAt: null, type: { in: [...older] }, userId } });
  await queueMail(tx, { data, eventKey, href, kind: type, subjectId: notice.subject(data), userId });
}

/**
 * Puts a mail in the queue, with the words it will say: they name nobody. Whether it is still wanted (switched off, read
 * in the meantime, no longer true) is decided when it is sent, see outbox.ts. False when it was in the queue already.
 */
export async function queueMail(tx: Tx, { at, data, eventKey, href, kind, subjectId, userId }: {
  /** Not before. Left out: after the catalogue's wait. */
  at?: Date;
  /** What its words are made of, for the kinds that need something. */
  data?: object;
  eventKey: string;
  href: string;
  kind: MailKind;
  subjectId: string;
  userId: string;
}) {
  const mail = mailOf(kind);
  if (!mail) return false;
  const due = at ?? new Date(Date.now() + (mail.wait ?? 0) * 60_000);
  const { count } = await tx.emailOutbox.createMany({
    data: {
      data: { due: due.toISOString(), eventKey, href, ...mailWords(kind, data) },
      idempotencyKey: `${userId}:${eventKey}`,
      kind,
      nextAttemptAt: due,
      subjectId,
      userId,
    },
    skipDuplicates: true,
  });
  return count > 0;
}
