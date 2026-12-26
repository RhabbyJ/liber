import { QUICK_REPLIES, SELLER_REPLIES, TOUR_REPLIES } from "@liber/validators";
import { dealWords, type DealRole, type DealState } from "../../lib/deal-text";
import { inSentence, TIME_ZONE } from "../../lib/format";
import { firstName } from "../../lib/person";
import { isSoon, TOURED_DAYS, tourDay, tourState, tourWhen, untilWhen, type Tour } from "../../lib/tour-times";
import { holdText } from "../invites/words";
import type { Chat } from "./chat";

/** Something that is waiting in a chat, or that comes next. */
export type NextStep = {
  kind: "ended" | "hold" | "letter" | "pick" | "reply" | "sent" | "tour" | "toured" | "wait";
  text: string;
  /** "wait" when it is the reader's turn. */
  tone: "good" | "info" | "wait";
};

/** Where a deal stands at this moment: an invite whose time ran out while the page was open has expired. */
export function stateNow(state: DealState, now: Date): DealState {
  return state.kind === "waiting" && new Date(state.replyBy) <= now ? { at: state.replyBy, kind: "ended", reason: "EXPIRED" } : state;
}
/** The moments at which that happens in these chats, for useClock(). */
export const endsOf = (chats: Chat[]) => chats.flatMap(({ state }) => (state.kind === "waiting" ? state.replyBy : []));

/** How it ended, whatever came after that. `name` is the first name of the other person. */
export function endText(state: Extract<DealState, { kind: "ended" }>, role: DealRole, name: string) {
  switch (state.reason) {
    case "BLOCKED_BY_YOU": return `You blocked ${name}.`;
    case "DECLINED": return `${name} declined this invite.`;
    case "ENDED_BY_OTHER": return `${name} ended this chat.`;
    case "WITHDRAWN": return `${name} withdrew this invite.`;
    default: return dealWords(state, role).sentence;
  }
}

/** Why nobody can write, for good or until a review is over. Undefined while the chat goes on. */
export function whyClosed({ answered, person, role, state }: Pick<Chat, "answered" | "person" | "role" | "state">, now: Date) {
  const name = firstName(person);
  const current = stateNow(state, now);
  if (current.kind === "ended") {
    const why = endText(current, role, name);
    if (!current.interestedAt) return why;
    return `${why} ${role === "BUYER" ? `You told ${name} that you're still interested.` : `${name} is still interested.`}`;
  }
  if (current.kind !== "hold") return undefined;
  return answered ? dealWords(current, role).sentence : holdText(current, role, name);
}

/** Where the buyer's profile opens, beside the home the chat is about. On hold it may be closed, and after a block it is. */
export const profileHref = ({ blocked, home, profileId, state }: Pick<Chat, "blocked" | "profileId" | "state"> & { home: { id: string } }) => (
  profileId && !blocked && state.kind !== "hold" ? `/buyers/${profileId}?home=${home.id}` : null);

/** The times somebody still has to choose from. */
export const openProposal = (tours: Tour[], now: Date) => tours.find((tour) => tourState(tour, now) === "PROPOSED");
/** The tour both have agreed on, until it is over. */
export const nextTour = (tours: Tour[], now: Date) => tours.find((tour) => tourState(tour, now) === "CONFIRMED");

/** On hold nobody knows whether an agreed tour takes place. */
export const HELD_TOUR = "Don't count on this tour until the hold is lifted.";

type ReadyLine = { label: string; text: string; value: string };
const ON_THE_WAY = 3 * 3_600_000;

/** Ready-made lines for the box: those above it, for the hours before a tour and until it is over, and those in its menu. */
export function readyLines({ role, toured, tours }: Pick<Chat, "role" | "toured" | "tours">, now: Date): { above: readonly ReadyLine[]; menu: readonly ReadyLine[] } {
  const at = nextTour(tours, now)?.startsAt;
  const hasTour = at || toured || tours.some((tour) => tourState(tour, now) === "DONE");
  return {
    above: at && Date.parse(at) - now.getTime() <= ON_THE_WAY ? TOUR_REPLIES : [],
    menu: role === "SELLER" ? SELLER_REPLIES : hasTour ? QUICK_REPLIES.filter(({ value }) => value !== "SEE_IT") : QUICK_REPLIES,
  };
}

/** What leads to the dialog with times. */
export function timesWords({ role, tours }: Pick<Chat, "role" | "tours">, now: Date) {
  if (nextTour(tours, now)) return "Change the tour";
  if (openProposal(tours, now)) return "Suggest other times";
  return role === "BUYER" ? "Request a tour" : "Suggest tour times";
}

/**
 * Whether to ask how the last tour was: for some days, until the reader has written, and a buyer until there is a letter.
 * A tour counts as soon as it is over, before the job has closed it.
 */
function asksAboutTour({ mayStartLetter, toured, tours, wroteAt }: Chat, now: Date) {
  const at = tours.find((tour) => tourState(tour, now) === "DONE")?.startsAt ?? toured;
  if (!at || now.getTime() - Date.parse(at) >= TOURED_DAYS * 86_400_000) return false;
  return mayStartLetter || !wroteAt || Date.parse(wroteAt) < Date.parse(at);
}

/** The lower the number, the more urgent. */
type Ranked = [rank: number, step: NextStep];

function aboutTour(tours: Tour[], now: Date, zone: string): Ranked[] {
  const at = nextTour(tours, now)?.startsAt;
  const proposal = openProposal(tours, now);
  const isTheirs = proposal?.by === "them";
  if (at && (isSoon(at, now) || new Date(at) <= now)) {
    if (!isTheirs || new Date(at) <= now) return [[0, { kind: "tour", text: `Tour ${tourWhen(at, now, zone)}`, tone: "good" }]];
    return [[0, { kind: "pick", text: `Move ${tourDay(at, now).toLowerCase()}'s tour?`, tone: "wait" }]];
  }
  if (isTheirs) return [[2, { kind: "pick", text: "Pick a tour time", tone: "wait" }]];
  if (at) return [[3, { kind: "tour", text: `Tour ${tourWhen(at, now, zone)}`, tone: "good" }]];
  return proposal ? [[4, { kind: "sent", text: "Tour suggested", tone: "info" }]] : [];
}

/** One that was declined, withdrawn or expired waits for nobody. It stays in the details and in the "+" menu. */
function aboutLetter(letter: Chat["letter"]): Ranked[] {
  if (!letter?.turn && letter?.tone !== "good") return [];
  const isMine = letter.turn === "you";
  return [[isMine ? 1 : 5, { kind: "letter", text: `LOI: ${inSentence(letter.label)}`, tone: isMine ? "wait" : letter.tone }]];
}

/**
 * What matters right now, the most urgent first: at most one thing about the tour and one about the letter. A tour in the
 * next hours comes before whatever waits for the reader, and that before what is planned. When there is nothing of all
 * that, it is the tour they have been on.
 */
export function nextSteps(chat: Chat, now: Date, zone: string): NextStep[] {
  const state = stateNow(chat.state, now);
  switch (state.kind) {
    case "waiting": {
      const until = untilWhen(state.replyBy, now, zone);
      return [chat.role === "BUYER" ? { kind: "reply", text: `Reply by ${until}`, tone: "wait" }
        : { kind: "wait", text: `Waiting for ${firstName(chat.person)} until ${until}`, tone: "info" }];
    }
    case "hold": return [{ kind: "hold", text: "On hold", tone: "info" }];
    case "ended": {
      const { label, tone } = dealWords(state, chat.role);
      return [{ kind: "ended", text: label, tone }];
    }
    default: {
      const steps = [...aboutTour(chat.tours, now, zone), ...aboutLetter(chat.letter)].sort(([one], [other]) => one - other).map(([, step]) => step);
      return steps.length || !asksAboutTour(chat, now) ? steps : [{ kind: "toured", text: "How was your tour?", tone: "info" }];
    }
  }
}

/** The most urgent of them. */
export const nextStep = (chat: Chat, now: Date, zone = TIME_ZONE): NextStep | null => nextSteps(chat, now, zone)[0] ?? null;
