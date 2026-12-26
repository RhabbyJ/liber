import { createCipheriv, createDecipheriv, createHmac, hkdfSync } from "node:crypto";
import { prisma } from "@liber/db";
import { notFound } from "../core/errors";
import { limit } from "../core/limit";
import { pepper } from "../core/pepper";
import { EMAIL_TOPICS, emailPreferences, setEmailPreference, type EmailTopic } from "./preferences";

/** So long a link in a mail works. */
const DAYS = 90;
const DAY_MS = 86_400_000;

const keyFor = (use: "nonce" | "seal") => Buffer.from(hkdfSync("sha256", pepper(), "", `liber unsubscribe ${use}`, 32));

/**
 * The part of a link that says whose mail about what to stop. It is sealed: nobody can read an account out of it or make
 * one up. The same person, topic and day give the same link, because a mail that is tried again must be the same mail.
 */
export function unsubscribeToken(userId: string, topic: EmailTopic, issued: Date) {
  const plain = [topic, Math.floor(issued.getTime() / DAY_MS), userId].join(" ");
  const nonce = createHmac("sha256", keyFor("nonce")).update(plain).digest().subarray(0, 12);
  const cipher = createCipheriv("aes-256-gcm", keyFor("seal"), nonce);
  const sealed = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), sealed]).toString("base64url");
}

/** Null for a link that is forged, damaged or older than DAYS. Which of these is nobody's business. */
export function readUnsubscribeToken(token: unknown, now = new Date()): { topic: EmailTopic; userId: string } | null {
  if (typeof token !== "string" || !/^[\w-]{40,200}$/.test(token)) return null;
  const bytes = Buffer.from(token, "base64url");
  try {
    const decipher = createDecipheriv("aes-256-gcm", keyFor("seal"), bytes.subarray(0, 12), { authTagLength: 16 }).setAuthTag(bytes.subarray(12, 28));
    const [topic, day, userId] = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8").split(" ");
    const age = Math.floor(now.getTime() / DAY_MS) - Number(day);
    return age <= DAYS && EMAIL_TOPICS.includes(topic as EmailTopic) ? { topic: topic as EmailTopic, userId } : null;
  } catch {
    return null;
  }
}

/** What a link in a mail is about, and whether that mail is on. Null for every link that does not work, also when the account is gone. */
export async function linkedPreference(token: unknown): Promise<{ on: boolean; topic: EmailTopic; userId: string } | null> {
  const link = readUnsubscribeToken(token);
  if (!link || !await prisma.user.findUnique({ select: { id: true }, where: { id: link.userId } })) return null;
  return { ...link, on: (await emailPreferences(link.userId))[link.topic] };
}

/** Turns the mail a link is about off, or on again. The link itself says whose, so nobody has to log in for it. */
export async function changeByLink(token: unknown, wanted: boolean) {
  const link = await linkedPreference(token);
  if (!link) throw notFound("This link no longer works.");
  await limit({ max: 60, name: "unsubscribe", per: 3_600 }, link.userId);
  await setEmailPreference(link.userId, link.topic, wanted);
}
