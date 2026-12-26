import { prisma } from "@liber/db";
import type { MailPreference } from "./catalogue";

/** Which e-mails somebody wants. In the app everything is always shown. */
export type EmailPreferences = { account: boolean; admin: boolean; invites: boolean; letters: boolean; messages: boolean; searches: boolean; tours: boolean };
export type EmailTopic = keyof EmailPreferences;

const COLUMNS = {
  account: "emailAccount", admin: "emailAdmin", invites: "emailInvites", letters: "emailLetters", messages: "emailMessages",
  searches: "emailSearches", tours: "emailTours",
} as const satisfies Record<EmailTopic, MailPreference>;

export const EMAIL_TOPICS = Object.keys(COLUMNS) as [EmailTopic, ...EmailTopic[]];

/** The switch a kind of mail belongs to, by the name the browser and the links in mails use. */
export const topicOf = (preference: MailPreference) => EMAIL_TOPICS.find((topic) => COLUMNS[topic] === preference)!;

/** Everybody gets every mail until they say otherwise, so most people have no row. */
export async function emailPreferences(userId: string): Promise<EmailPreferences> {
  const row = await prisma.notificationPreference.findUnique({ where: { userId } });
  return Object.fromEntries(EMAIL_TOPICS.map((topic) => [topic, row?.[COLUMNS[topic]] ?? true])) as EmailPreferences;
}

/** Turns one kind of mail on or off. The others stay as they are, also when two switches are pressed at once. */
export async function setEmailPreference(userId: string, topic: EmailTopic, wanted: boolean) {
  const change = { [COLUMNS[topic]]: wanted };
  await prisma.notificationPreference.upsert({ create: { userId, ...change }, select: { userId: true }, update: change, where: { userId } });
}
