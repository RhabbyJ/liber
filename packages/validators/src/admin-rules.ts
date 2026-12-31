// Which paper proves what, and the reasons admins choose from. Plain lists, so the browser needs no zod for them.
import { labelOf, type Badge } from "./catalog";

/**
 * A buyer's papers. Each one proves one badge, and nothing else gives that badge. It counts until the day on it, if it is
 * of a kind that says one (`dated`), and `days` at most. `sentence` is its name in the middle of a sentence, `short` where
 * it is clear which one is meant.
 */
export const BUYER_DOCUMENTS = [
  { badge: "PRE_APPROVED", dated: true, days: 90, label: "Pre-approval letter", sentence: "pre-approval letter", short: "letter", value: "PRE_APPROVAL" },
  { badge: "VERIFIED_FUNDS", dated: false, days: 90, label: "Proof of funds", sentence: "proof of funds", short: "document", value: "VERIFIED_FUNDS" },
  { badge: "VERIFIED_IDENTITY", dated: true, days: 365, label: "Photo ID", sentence: "photo ID", short: "ID", value: "IDENTITY" },
] as const satisfies readonly { badge: Badge; dated: boolean; days: number; label: string; sentence: string; short: string; value: string }[];
export type BuyerDocument = (typeof BUYER_DOCUMENTS)[number]["value"];

/** The two papers behind a home. They are looked at and decided together. */
export const HOME_DOCUMENTS = [
  { label: "Photo ID", value: "GOVERNMENT_ID" },
  { label: "Tax bill or deed", value: "PROPERTY_ADDRESS_PROOF" },
] as const;
export type HomeDocument = (typeof HOME_DOCUMENTS)[number]["value"];

// Ready-made reasons. The label is the sentence the person reads, so each one says what to do next where it can.
type Reason = { readonly label: string; readonly value: string };
const OTHER = { label: "Another reason", value: "OTHER" } as const;

/**
 * `about` is the paper that has to be sent again, and the other one stays. Without it everything they sent has to. The first
 * two say the same about a photo ID that was sent and about one that Stripe has checked.
 */
export const HOME_REJECTIONS = [
  { label: "The name on the photo ID isn't the owner's name on the other paper.", value: "ID_NAME" },
  { about: "PROPERTY_ADDRESS_PROOF", label: "The name on your checked ID isn't the owner's name on the tax bill or deed.", value: "CHECKED_NAME" },
  { about: "GOVERNMENT_ID", label: "The photo ID has expired or can't be read.", value: "ID_INVALID" },
  { about: "PROPERTY_ADDRESS_PROOF", label: "The tax bill or deed shows another address.", value: "PAPER_ADDRESS" },
  { about: "PROPERTY_ADDRESS_PROOF", label: "The tax bill or deed doesn't show who owns the home.", value: "PAPER_OWNER" },
  { about: "PROPERTY_ADDRESS_PROOF", label: "The home belongs to a trust or a company. Add the page that names you.", value: "PAPER_TRUST" },
  { about: "PROPERTY_ADDRESS_PROOF", label: "The tax bill or deed is too old. Send a recent one.", value: "PAPER_OLD" },
  { about: "PROPERTY_ADDRESS_PROOF", label: "The tax bill or deed can't be read. Send a sharper photo or the original PDF.", value: "PAPER_UNREADABLE" },
  { about: "PROPERTY_ADDRESS_PROOF", label: "The tax bill or deed needs a password. Send one that opens without it.", value: "PAPER_LOCKED" },
  { label: "This home is already verified on another account.", value: "ADDRESS_TAKEN" },
  OTHER,
] as const satisfies readonly (Reason & { about?: HomeDocument })[];

// Nobody sends anything again for a mistake of ours: what was approved by mistake waits for a decision again, as it is.
const MISTAKE = { label: "It was approved by mistake. We're looking at it again.", value: "MISTAKE" } as const;
export const isOurMistake = (reason: string) => reason === MISTAKE.value;
/** The same for the words that were kept: a seller's access waits then because an admin took it back, not because they asked. */
export const saysOurMistake = (words: string | null | undefined) => Boolean(words?.startsWith(MISTAKE.label));

/** For an approval that is taken back. */
export const HOME_REVOCATIONS = [
  { label: "The home has a new owner.", value: "NEW_OWNER" },
  { about: "GOVERNMENT_ID", label: "The photo ID turned out not to be right. Send a new one.", value: "ID_WRONG" },
  { about: "PROPERTY_ADDRESS_PROOF", label: "The tax bill or deed turned out not to be right. Send a new one.", value: "PAPER_WRONG" },
  MISTAKE,
  OTHER,
] as const satisfies readonly (Reason & { about?: HomeDocument })[];

/** The paper a reason is about, or nothing when it is about everything that was sent. */
export function wrongPaper(reason: string): HomeDocument | undefined {
  const rule = [...HOME_REJECTIONS, ...HOME_REVOCATIONS].find(({ value }) => value === reason);
  return rule && "about" in rule ? rule.about : undefined;
}

/** `for` narrows a reason to the papers it can be about. */
export const DOCUMENT_REJECTIONS = [
  { label: "The name on the document isn't the name on your account.", value: "NAME" },
  { label: "The document is out of date. Send a current one.", value: "EXPIRED" },
  { for: ["PRE_APPROVAL", "VERIFIED_FUNDS"], label: "The document doesn't show an amount.", value: "NO_AMOUNT" },
  { for: ["PRE_APPROVAL", "VERIFIED_FUNDS"], label: "The document doesn't show which lender or bank it comes from.", value: "NO_ISSUER" },
  { label: "The file can't be read. Send a sharper photo or the original PDF.", value: "UNREADABLE" },
  { label: "The file needs a password. Send one that opens without it.", value: "LOCKED" },
  { label: "This is another kind of document.", value: "WRONG_KIND" },
  OTHER,
] as const satisfies readonly (Reason & { for?: readonly BuyerDocument[] })[];

/** For a badge that ends early, with the paper behind it. */
export const BADGE_ENDINGS = [
  { label: "The document is no longer valid.", value: "NO_LONGER_VALID" },
  { label: "The lender or bank couldn't confirm it.", value: "NOT_CONFIRMED" },
  MISTAKE,
  { label: "You asked us to remove it.", value: "ASKED" },
  OTHER,
] as const satisfies readonly Reason[];

export const SELLER_REJECTIONS = [
  { label: "Add the home you want to sell first, then ask again.", value: "NO_HOME" },
  { label: "Enter your full name as it is on your papers, then ask again.", value: "NAME" },
  { label: "You already have another account on LiberDoor.", value: "TWICE" },
  { label: "Seller accounts are for people with a home to sell.", value: "NOT_SELLING" },
  OTHER,
] as const satisfies readonly Reason[];

/** For a whole account. */
export const SUSPENSIONS = [
  { label: "Messages that go against our rules.", value: "MESSAGES" },
  { label: "Information that turned out to be wrong.", value: "FALSE_INFORMATION" },
  { label: "Asking for money or a deal outside of LiberDoor.", value: "OUTSIDE_PAYMENT" },
  { label: "Treating people differently for who they are.", value: "DISCRIMINATION" },
  OTHER,
] as const satisfies readonly Reason[];

/** For a seller's access. */
export const SELLER_HOLDS = [MISTAKE, ...SUSPENSIONS] as const satisfies readonly Reason[];

/** A hidden profile comes back to the admins as soon as the buyer has changed it. */
export const PROFILE_HIDINGS = [
  { label: "Your text has contact details in it. Take them out.", value: "CONTACT_DETAILS" },
  { label: "Keep your text about the home you want, not about people.", value: "ABOUT_PEOPLE" },
  { label: "The budget or the places don't look right. Correct them.", value: "NOT_REAL" },
  OTHER,
] as const satisfies readonly Reason[];

/** For one invite or chat. Only admins read these: the two people hear that it has ended. */
export const DEAL_ENDINGS = [
  { label: "One of the two asked us to end it.", value: "ASKED" },
  { label: "Messages that go against our rules.", value: "MESSAGES" },
  { label: "Asking for money or a deal outside of LiberDoor.", value: "OUTSIDE_PAYMENT" },
  { label: "The invite was a mistake.", value: "MISTAKE" },
  OTHER,
] as const satisfies readonly Reason[];

/** Only admins read these. The person who reported hears that somebody looked at it. */
export const REPORT_DISMISSALS = [
  { label: "Nothing in it goes against our rules.", value: "WITHIN_RULES" },
  { label: "The two of them misunderstood each other.", value: "MISUNDERSTANDING" },
  { label: "It was already dealt with.", value: "DEALT_WITH" },
  OTHER,
] as const satisfies readonly Reason[];

/** About a message several of the first three at once, about a buyer's page one of the last two. */
export const REPORT_STEPS = [
  { label: "Hide the message", value: "HIDE" },
  { label: "End the chat", value: "END" },
  { label: "Suspend the person", value: "SUSPEND" },
  { label: "Hide the profile", value: "HIDE_PROFILE" },
] as const;
export type ReportStep = (typeof REPORT_STEPS)[number]["value"];
/** Whoever is told to change a profile has to read what is wrong with it. */
export const stepReasons = (steps: readonly ReportStep[]) => (steps.includes("HIDE_PROFILE") ? PROFILE_HIDINGS : SUSPENSIONS);

export const REASON_NOTE_MAX = 500;

/** "Another reason" says nothing by itself. */
export const needsWords = (reason: string) => reason === OTHER.value;

/** What the person reads: the chosen sentence and whatever the admin added. */
export function reasonText(list: readonly Reason[], value: string, note?: string) {
  return [needsWords(value) ? "" : labelOf(list, value), note ?? ""].filter(Boolean).join(" ");
}

/** The other way round, for whoever changes a decision: which reason it was, and what the admin had added. */
export function reasonOf(list: readonly Reason[], words: string) {
  const chosen = list.find(({ label, value }) => !needsWords(value) && `${words} `.startsWith(`${label} `));
  return chosen ? { note: words.slice(chosen.label.length).trim(), value: chosen.value } : { note: words, value: OTHER.value };
}
