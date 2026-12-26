import type { AppRole } from "../server/authz";
import type { EmailTopic } from "../server/notify/preferences";

type Topic = {
  /** Completes "emails about …" in the mails themselves and on the unsubscribe page. */
  about: string;
  /** What a switch covers, for the people it matters to. */
  for: Partial<Record<AppRole, string>>;
  label: string;
};

/** The kinds of mail people can switch off, in the order of the settings. */
export const TOPICS: Record<EmailTopic, Topic> = {
  invites: { about: "invites", for: { BUYER: "New invites, a reminder before they expire, and new prices.", SELLER: "Replies to your invites." }, label: "Invites" },
  messages: { about: "messages", for: { BUYER: "When a message waits for you.", SELLER: "When a message waits for you." }, label: "Messages" },
  tours: {
    about: "tours", for: { BUYER: "New times, changes and reminders.", SELLER: "New times, changes and reminders." }, label: "Tours",
  },
  letters: {
    about: "letters of intent",
    for: { BUYER: "New terms, answers, and a reminder before they expire.", SELLER: "New terms, answers, and a reminder before they expire." },
    label: "Letters of intent",
  },
  searches: {
    about: "saved searches and buyers",
    for: { ADMIN: "New buyers who match, and news about buyers you saved.", SELLER: "New buyers who match, and news about buyers you saved." }, label: "Saved searches and buyers",
  },
  account: {
    about: "your account",
    for: { BUYER: "Decisions on your documents, badges that end, and a reminder to publish your profile.", SELLER: "Decisions on your homes and your seller account." },
    label: "Your account",
  },
  admin: { about: "admin work", for: { ADMIN: "Once a day, when something waits for a decision." }, label: "Daily summary" },
};

/** The switches that matter to somebody with these roles, with what each one covers for them. */
export function topicsFor(roles: AppRole[]) {
  return (Object.keys(TOPICS) as EmailTopic[]).flatMap((topic) => {
    const covers = [...new Set(roles.flatMap((role) => TOPICS[topic].for[role] ?? []))];
    return covers.length ? [{ covers: covers.join(" "), label: TOPICS[topic].label, topic }] : [];
  });
}
