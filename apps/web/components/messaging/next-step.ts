import { AGREED_REPLIES, QUICK_REPLIES, SELLER_REPLIES, TOUR_REPLIES } from "@liber/validators";
import { dealWords, heldLetter, type DealRole, type DealState } from "../../lib/deal-text";
import { inSentence, TIME_ZONE } from "../../lib/format";
import { firstName } from "../../lib/person";
import { isSoon, TOURED_DAYS, tourDay, tourState, tourWhen, untilWhen, WAY_IN, type Tour } from "../../lib/tour-times";
import { holdText } from "../invites/words";
import type { Chat } from "./chat";

/** Something that is waiting in a chat, or that comes next. */
export type NextStep = {
  kind: "answer" | "ended" | "hold" | "letter" | "pick" | "reply" | "sent" | "tour" | "toured" | "wait";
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
    case "LEFT": return `${name} closed their account, which ended this chat.`;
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

/** Where the buyer's profile opens, beside the home the chat is about. On hold it may be closed, and after a block it is, or once they have left. */
export const profileHref = ({ blocked, home, profileId, state }: Pick<Chat, "blocked" | "profileId" | "state"> & { home: { id: string } }) => (
  profileId && !blocked && state.kind !== "hold" && !(state.kind === "ended" && state.reason === "LEFT") ? `/buyers/${profileId}?home=${home.id}` : null);

/** The times somebody still has to choose from. */
export const openProposal = (tours: Tour[], now: Date) => tours.find((tour) => tourState(tour, now) === "PROPOSED");
/** The tour both have agreed on, until it is over. */
export const nextTour = (tours: Tour[], now: Date) => tours.find((tour) => tourState(tour, now) === "CONFIRMED");

/** On hold nobody knows whether an agreed tour takes place. */
export const HELD_TOUR = "Don't count on this tour until the hold is lifted.";

type ReadyLine = { label: string; text: string; value: string };
const ON_THE_WAY = 3 * 3_600_000;
const SAY_WAY_IN: readonly ReadyLine[] = [{ label: "Say how to get in", text: WAY_IN, value: "WAY_IN" }];

/** Ready-made lines for the box: those above it, for a tour both agreed on, and those in its menu. */
export function readyLines({ letter, role, toured, tours }: Pick<Chat, "letter" | "role" | "toured" | "tours">, now: Date): { above: readonly ReadyLine[]; menu: readonly ReadyLine[] } {
  const next = nextTour(tours, now);
  const at = next?.startsAt;
  const isNear = at && Date.parse(at) - now.getTime() <= ON_THE_WAY;
  const hasTour = at || toured || tours.some((tour) => tourState(tour, now) === "DONE");
  return {
    above: [...(next && role === "SELLER" && !next.wayIn ? SAY_WAY_IN : []), ...(isNear ? TOUR_REPLIES : [])],
    menu: letter?.tone === "good" ? AGREED_REPLIES : role === "SELLER" ? SELLER_REPLIES : hasTour ? QUICK_REPLIES.filter(({ value }) => value !== "SEE_IT") : QUICK_REPLIES,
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
  return proposal ? [[4, { kind: "sent", text: `Tour suggested, until ${untilWhen(proposal.slots.at(-1)!.at, now, zone)}`, tone: "info" }]] : [];
}

function aboutLetter({ letter, person }: Chat): Ranked[] {
  if (letter?.turn === "them") return [[5, { kind: "letter", text: `LOI: waiting for ${firstName(person)}`, tone: "info" }]];
  if (!letter?.turn && letter?.tone !== "good") return [];
  const isMine = letter.turn === "you";
  return [[isMine ? 1 : 5, { kind: "letter", text: `LOI: ${inSentence(letter.label)}`, tone: isMine ? "wait" : letter.tone }]];
}

/** After so many days without an answer the last message of the other person is something that waits. Then the bell says so once, too. */
export const SILENT_DAYS = 3;
const aboutSilence = ({ last }: Chat, now: Date): NextStep[] => (last.they && now.getTime() - Date.parse(last.at) >= SILENT_DAYS * 86_400_000
  ? [{ kind: "answer", text: "Waiting for your answer", tone: "info" }] : []);

const OVER_DAYS = 7;
/** One that was declined, withdrawn or expired waits for nobody, but for a week it is still what the two would talk about. Then it stays in the details. */
const aboutOver = (letter: Chat["letter"], now: Date): NextStep[] => (letter?.over && now.getTime() - Date.parse(letter.over) < OVER_DAYS * 86_400_000
  ? [{ kind: "letter", text: `LOI: ${inSentence(letter.label)}`, tone: "info" }] : []);

/** On hold: until when a letter could be answered, or that its time is over. */
export const heldWords = ({ letter, person }: Chat, now: Date) => (letter?.held || (letter?.state === "expired" && aboutOver(letter, now).length) ? heldLetter(letter.held, firstName(person), now) : null);

/**
 * What matters right now, the most urgent first: at most one thing about the tour and one about the letter. A tour in the
 * next hours comes before whatever waits for the reader, and that before what is planned. When there is nothing of all
 * that, it is the tour they have been on, or a message nobody has answered. A letter that has just come to nothing is last.
 */
export function nextSteps(chat: Chat, now: Date, zone: string): NextStep[] {
  const state = stateNow(chat.state, now);
  switch (state.kind) {
    case "waiting": {
      const until = untilWhen(state.replyBy, now, zone);
      return [chat.role === "BUYER" ? { kind: "reply", text: `Reply by ${until}`, tone: "wait" }
        : { kind: "wait", text: `No reply yet, until ${until}`, tone: "info" }];
    }
    case "hold": {
      const { letter } = chat;
      const end = letter?.held && new Date(letter.held.until) > now ? letter.held.until : null;
      return [{ kind: "hold", text: "On hold", tone: "info" }, ...(end ? [{ kind: "letter", text: `LOI runs out ${untilWhen(end, now, zone)}`, tone: "info" } as const] : aboutOver(letter, now))];
    }
    case "ended": {
      const { label, tone } = dealWords(state, chat.role);
      return [{ kind: "ended", text: label, tone }];
    }
    default: {
      const steps = [...aboutTour(chat.tours, now, zone), ...aboutLetter(chat)].sort(([one], [other]) => one - other).map(([, step]) => step);
      if (steps.length) return [...steps, ...aboutOver(chat.letter, now)];
      if (asksAboutTour(chat, now)) return [{ kind: "toured", text: "How was your tour?", tone: "info" }];
      return [...aboutSilence(chat, now), ...aboutOver(chat.letter, now)];
    }
  }
}

/** The most urgent of them. */
export const nextStep = (chat: Chat, now: Date, zone = TIME_ZONE): NextStep | null => nextSteps(chat, now, zone)[0] ?? null;
