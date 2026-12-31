// The fixed words and limits of chats. No zod in here: the browser loads this file.

/** The most characters in one message. */
export const MESSAGE_MAX = 2_000;

/** Ready-made lines for a seller, like the buyer's QUICK_REPLIES: they fill the box and can be changed there. */
export const SELLER_REPLIES = [
  { label: "Offer details", text: "Is there anything about the home you'd like to know, or more photos you'd like to see?", value: "SELLER_OFFER_DETAILS" },
  { label: "Ask about timing", text: "When would you like to buy, and how flexible is your timing?", value: "SELLER_ASK_TIMING" },
  { label: "Talk about next steps", text: "Would you like to talk about what the next steps could be?", value: "SELLER_ASK_NEXT_STEPS" },
] as const;

/** For either of the two once they have agreed on terms. */
export const AGREED_REPLIES = [
  { label: "Who prepares the agreement?", text: "Who should prepare the purchase agreement? I'd suggest we decide this week.", value: "AGREED_WHO_PREPARES" },
  { label: "Which escrow company?", text: "Do you have an escrow company you'd like to use?", value: "AGREED_ESCROW" },
  { label: "How is it going?", text: "How is it going on your side? Is there anything you need from me?", value: "AGREED_PROGRESS" },
] as const;

/** For either of the two on the way to a tour. Phone numbers are not exchanged here, so the chat is the only way. */
export const TOUR_REPLIES = [
  { label: "On my way", text: "I'm on my way.", value: "ON_MY_WAY" },
  { label: "Running late", text: "I'm running about 10 minutes late.", value: "RUNNING_LATE" },
  { label: "I'm here", text: "I'm here.", value: "HERE" },
] as const;

/** The most rows of the list that can be asked for by their ids. */
export const CHAT_ROWS_MAX = 50;

/** The tabs above the list. */
export const CHAT_TABS = [
  { label: "All", value: "all" },
  { label: "Unread", value: "unread" },
  { label: "Archived", value: "archived" },
] as const;
export type ChatTab = (typeof CHAT_TABS)[number]["value"];

/** Why somebody reports a message. */
export const REPORT_REASONS = [
  { label: "Harassment or threats", value: "HARASSMENT_OR_THREAT" },
  { label: "Discrimination", value: "DISCRIMINATORY_CONTENT" },
  { label: "Fraud or a scam", value: "FRAUD_OR_SCAM" },
  { label: "Asks for payment outside LiberDoor", value: "OFF_PLATFORM_PAYMENT_REQUEST" },
  { label: "Asks for sensitive information", value: "SENSITIVE_INFORMATION_REQUEST" },
  { label: "Spam", value: "SPAM" },
  { label: "Something else", value: "OTHER" },
] as const;
/** Why a seller reports a buyer's page. The database knows the same reasons for both. */
export const PROFILE_REPORT_REASONS = [
  { label: "Contact details or ads in the text", value: "SPAM" },
  { label: "Not a real buyer, or a scam", value: "FRAUD_OR_SCAM" },
  { label: "Offensive or discriminating words", value: "DISCRIMINATORY_CONTENT" },
  { label: "Something else", value: "OTHER" },
] as const;
export const REPORT_DETAILS_MAX = 1_000;
