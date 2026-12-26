import { contactDetailIn } from "./buyer-rules";

// The words of an invite, for the page, the preview and the server alike. No zod in here: the browser loads this file.

/** How long a buyer has to reply. */
export const INVITE_HOURS = 48;
/** The most invites one seller sends in any 24 hours. Raising it is the owner's decision. */
export const INVITES_PER_DAY = 25;
/** The most characters a seller adds in their own words. */
export const INVITE_NOTE_MAX = 500;

/**
 * How an invite begins; the seller chooses one. Value, version and the finished words are stored with every invite, so a
 * changed sentence needs the next version.
 */
export const OPENINGS = [
  { label: "Offer a tour", text: "I think this home could suit you. Would you like to come and see it?", value: "SELLER_PRIVATE_VIEWING", version: 2 },
  { label: "Offer details", text: "I think this home could suit you. Would you like more photos or details?", value: "SELLER_MORE_DETAILS", version: 2 },
  { label: "Ask about timing", text: "Would this home fit what you're looking for, and your timing?", value: "SELLER_TIMING_AND_PLANS", version: 2 },
  { label: "Offer to talk", text: "Would you like to talk about this home and what the next steps could be?", value: "SELLER_NEXT_STEPS", version: 2 },
] as const;
export type Opening = (typeof OPENINGS)[number]["value"];

/** What a seller can send once, after a day without a reply. Stored like an opening. */
export const INVITE_REMINDER = { text: "Just a reminder about my invite. Would you like to see this home?", value: "SELLER_REMINDER", version: 1 } as const;

/** Ready-made first words for a buyer. They fill the box and can be changed there; none of them says no. */
export const QUICK_REPLIES = [
  { label: "I'd like to see it", text: "I'd like to see this home. When would suit you?", value: "SEE_IT" },
  { label: "Tell me more", text: "This home looks interesting. Can you tell me more about it?", value: "TELL_ME_MORE" },
  { label: "What condition is it in?", text: "What condition is the home in? Has anything big been replaced lately?", value: "CONDITION" },
  { label: "I have questions", text: "I'm interested, and I have a few questions first.", value: "QUESTIONS" },
] as const;

/** The words of an invite: a greeting, the opening and what the seller added. `name` is the buyer's first name. */
export function inviteText({ name, note, opening }: { name: string; note?: string; opening: Opening }) {
  const { text } = OPENINGS.find(({ value }) => value === opening)!;
  const greeting = name && name !== "Member" ? `Hi ${name},` : "Hi,";
  const begin = `${greeting} ${text.startsWith("I ") ? text : text[0]!.toLowerCase() + text.slice(1)}`;
  return note?.trim() ? `${begin}\n\n${note.trim()}` : begin;
}

/** Whether a text holds a phone number, an email address or a link. A reminder for honest people, not a wall. */
export const hasContactDetails = (text: string) => contactDetailIn(text) !== null;

export const NO_CONTACT_DETAILS = "Leave out phone numbers, email addresses and links. Once they reply, you can write to each other here.";
