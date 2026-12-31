import { countOf, endTime } from "./format";
import type { DealState } from "./deal-text";

// What an invite that is over leaves room for. One place, so that the invites, the chat and a buyer's page agree.

/** What a seller can do after an invite has ended: offer the same home once more, or another one of theirs. */
export type NextStep = "AGAIN" | "OTHER_HOME";

/** The buyer said no to the home, before or after they had replied, and has not taken it back. After any other ending the same one can be offered again. */
export const turnedDown = (state: DealState) => state.kind === "ended" && !state.interestedAt && (state.reason === "DECLINED" || state.reason === "ENDED_BY_OTHER");

/** One of the two said no, as the seller sees it. An invite that ran out, or that the seller took back, was no answer. */
export const saidNo = (state: DealState) => state.kind === "ended" && !state.interestedAt && state.reason !== "EXPIRED" && state.reason !== "WITHDRAWN_BY_YOU";

/** Why no invite can go out now: the plan has no more, or it were too many for one day. */
export const noneLeftText = ({ days, most, nextAt }: { days: number; most: number; nextAt: string | null }) =>
  `${days === 1 ? `You've sent ${countOf(most, "invite")} in the last 24 hours.` : `Your plan has ${countOf(most, "invite")} in ${days} days, and they're used up.`} The next one is possible on ${endTime(nextAt!)}${days === 1 ? "" : " at the earliest"}.`;

/** "2 of 3 invites left in 30 days", or "None of 3 invites left in 30 days". */
export const leftText = ({ days, left, most }: { days: number; left: number; most: number }) =>
  `${left || "None"} of ${countOf(most, "invite")} left in ${days === 1 ? "24 hours" : `${days} days`}`;

/** The button for that step. */
export function nextStepLink(step: NextStep, { buyerProfileId, homeId }: { buyerProfileId: string; homeId: string }) {
  const form = `/seller/invite/${buyerProfileId}`;
  return step === "AGAIN" ? { href: `${form}?home=${homeId}`, label: "Invite again" } : { href: form, label: "Invite to another home" };
}
