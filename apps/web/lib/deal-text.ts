import { endTime, money } from "./format";

/**
 * One invite and everything that hangs on it (chat, tours, letter) is a "deal". This is its state as one of
 * the two people may know it: the server has already left out what the other side must not learn, such as a block.
 */
export type DealState =
  | { kind: "waiting"; replyBy: string }
  | { kind: "open" }
  /** Paused, not over. `cause` is only set for the person it is about, who may have to do something. */
  | { cause?: "account" | "home" | "profile"; kind: "hold" }
  /** `interestedAt`: when a buyer who had said no, or nothing, took that back, until they are invited to this home again. */
  | { at: string; interestedAt?: string; kind: "ended"; reason: DealEnd };

export type DealEnd =
  | "ENDED"
  /** The other person has closed their account. */
  | "LEFT"
  | "ENDED_BY_OTHER"
  | "ENDED_BY_YOU"
  | "BLOCKED_BY_YOU"
  | "DECLINED"
  | "DECLINED_BY_YOU"
  | "EXPIRED"
  | "HOME_ARCHIVED_BY_YOU"
  | "HOME_CHANGED_BY_YOU"
  | "HOME_GONE"
  /** To its seller: it went to another buyer. */
  | "HOME_SOLD_BY_YOU"
  /** To this buyer. */
  | "SOLD"
  | "WITHDRAWN"
  | "WITHDRAWN_BY_YOU";

export type DealRole = "BUYER" | "SELLER";

const ENDS: Record<DealEnd, { label: string; sentence: string }> = {
  BLOCKED_BY_YOU: { label: "Blocked", sentence: "You blocked this person. Neither of you can write here." },
  DECLINED: { label: "Declined", sentence: "The buyer declined this invite." },
  DECLINED_BY_YOU: { label: "Declined", sentence: "You declined this invite." },
  ENDED: { label: "Ended", sentence: "This chat has ended." },
  ENDED_BY_OTHER: { label: "Ended", sentence: "The other person ended this chat." },
  ENDED_BY_YOU: { label: "Ended", sentence: "You ended this chat." },
  EXPIRED: { label: "Expired", sentence: "This invite expired without a reply." },
  LEFT: { label: "Ended", sentence: "The other person closed their account, which ended this chat." },
  HOME_ARCHIVED_BY_YOU: { label: "Ended", sentence: "You archived this home, which ended its chats." },
  HOME_CHANGED_BY_YOU: { label: "Ended", sentence: "The home's address changed, which ended its chats." },
  HOME_GONE: { label: "Ended", sentence: "This home is no longer available." },
  HOME_SOLD_BY_YOU: { label: "Ended", sentence: "You sold this home, which ended its other chats." },
  SOLD: { label: "Sale closed", sentence: "The sale has closed, and with it this chat." },
  WITHDRAWN: { label: "Withdrawn", sentence: "The seller withdrew this invite." },
  WITHDRAWN_BY_YOU: { label: "Withdrawn", sentence: "You withdrew this invite." },
};

type Words = { label: string; /** Where the person can end the pause themselves, or where the reason stands. */ link?: { href: string; label: string }; sentence: string };

const HOLDS: Record<"account" | "home" | "profile", Omit<Words, "label">> = {
  account: { link: { href: "/account", label: "Open your account" }, sentence: "Your seller account is on hold. Your account page says why." },
  home: { sentence: "This home has to be verified again. You can write once that is done." },
  profile: { link: { href: "/buyer/profile", label: "See your profile" }, sentence: "Your profile is hidden. You can write again once you've changed it and we've looked at it." },
};
const HOLD = { sentence: "This chat is on hold. You can write again when the hold is lifted." };

/** The one wording for a state: a word or two for lists, a sentence for the place where somebody would act. */
export function dealWords(state: DealState, role: DealRole): Words & { tone: "good" | "info" | "wait" } {
  switch (state.kind) {
    case "waiting":
      return role === "BUYER"
        ? { label: "Waiting for your reply", sentence: "Reply to keep this invite open.", tone: "wait" }
        : { label: "Waiting for a reply", sentence: "You can write once the buyer replies.", tone: "wait" };
    case "open":
      return { label: "In contact", sentence: "", tone: "good" };
    case "hold":
      return { ...(state.cause ? HOLDS[state.cause] : HOLD), label: "On hold", tone: "wait" };
    case "ended":
      return { ...ENDS[state.reason], ...(state.interestedAt && role === "SELLER" ? { label: "Still interested", tone: "good" } : { tone: "info" }) };
  }
}

/** On hold nobody can answer a letter of intent, but its time runs on. Everywhere it shows, it says until when, and what can be done after that. */
export function heldLetter(held: { by: "them" | "you"; until: string } | null, name: string, now: Date) {
  const again = "the same terms can be submitted again";
  if (!held || new Date(held.until) <= now) return `The LOI has expired. Once the hold is lifted, ${again}.`;
  return `Once the hold is lifted, ${held.by === "you" ? "you" : name} can answer the LOI until ${endTime(held.until)}. After that ${again}.`;
}

export type SystemEvent =
  | "DEAL_ENDED" | "INVITE_ACCEPTED"
  | "LOI_AGREED" | "LOI_CORRECTED" | "LOI_COUNTERED" | "LOI_DECLINED" | "LOI_EXPIRED" | "LOI_SUBMITTED" | "LOI_WITHDRAWN"
  | "LOI_CONTRACT" | "LOI_CORRECTED_OUTCOME" | "LOI_FELL_THROUGH" | "LOI_SALE_CLOSED" | "LOI_SELLER_NAMED"
  | "PRICE_CHANGED"
  | "TOUR_CANCELLED" | "TOUR_CONFIRMED" | "TOUR_DECLINED" | "TOUR_PROPOSED";

/** True for one suggested time and for three. */
const DID: Record<Exclude<SystemEvent, "LOI_CORRECTED" | "LOI_EXPIRED" | "PRICE_CHANGED">, string> = {
  DEAL_ENDED: "ended this chat",
  INVITE_ACCEPTED: "accepted the invite",
  LOI_AGREED: "agreed to the terms for contract preparation",
  LOI_CONTRACT: "said that there is a contract now",
  LOI_CORRECTED_OUTCOME: "corrected where the sale stands",
  LOI_COUNTERED: "submitted a counter",
  LOI_DECLINED: "declined the letter of intent",
  LOI_FELL_THROUGH: "said that the sale fell through",
  LOI_SALE_CLOSED: "said that the sale has closed",
  LOI_SELLER_NAMED: "added the seller's contact to the LOI",
  LOI_SUBMITTED: "submitted a letter of intent",
  LOI_WITHDRAWN: "withdrew the letter of intent",
  TOUR_CANCELLED: "canceled the tour",
  TOUR_CONFIRMED: "confirmed the tour",
  TOUR_DECLINED: "can't make it then",
  TOUR_PROPOSED: "suggested a tour",
};

/**
 * A system line in a chat. `actor` is "you", the other person's name, or null when nobody in particular did it. `about`
 * says more: the new price, "again" for a letter with the terms of the last one, "counter" for a counter that was corrected or ran out.
 */
export function systemLine(event: SystemEvent, actor: string | null, about?: string | null) {
  if (event === "LOI_EXPIRED") return `The ${about === "counter" ? "counter" : "letter of intent"} expired without a reply.`;
  if (event === "PRICE_CHANGED") return `The price is now ${money(Number(about))}.`;
  if (event === "DEAL_ENDED" && !actor) return "This chat has ended.";
  const [who, their, propose] = actor === "you" ? ["You", "your", "propose"] : [actor ?? "Somebody", "their", "proposes"];
  if (event === "LOI_CORRECTED") return `${who} corrected ${their} ${about === "counter" ? "counter" : "letter of intent"}.`;
  if (about === "again" && (event === "LOI_COUNTERED" || event === "LOI_SUBMITTED")) return `${who} ${propose} the same terms again.`;
  return `${who} ${DID[event]}.`;
}
