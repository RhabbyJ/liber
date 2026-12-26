import type { DealState } from "./deal-text";

// What an invite that is over leaves room for. One place, so that the invites, the chat and a buyer's page agree.

/** What a seller can do after an invite has ended: offer the same home once more, or another one of theirs. */
export type NextStep = "AGAIN" | "OTHER_HOME";

/** The buyer said no to the home, before or after they had replied, and has not taken it back. After any other ending the same one can be offered again. */
export const turnedDown = (state: DealState) => state.kind === "ended" && !state.interestedAt && (state.reason === "DECLINED" || state.reason === "ENDED_BY_OTHER");

/** One of the two said no, as the seller sees it. An invite that ran out, or that the seller took back, was no answer. */
export const saidNo = (state: DealState) => state.kind === "ended" && !state.interestedAt && state.reason !== "EXPIRED" && state.reason !== "WITHDRAWN_BY_YOU";

/** The button for that step. */
export function nextStepLink(step: NextStep, { buyerProfileId, homeId }: { buyerProfileId: string; homeId: string }) {
  const form = `/seller/invite/${buyerProfileId}`;
  return step === "AGAIN" ? { href: `${form}?home=${homeId}`, label: "Invite again" } : { href: form, label: "Invite to another home" };
}
