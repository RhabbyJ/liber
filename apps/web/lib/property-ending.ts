import { countOf, dateTime } from "./format";

/** What stops when a home gets another address or is archived. The names are the buyers' first ones. */
export type Ending = {
  /** Open ones. */
  chats: number;
  /** Without an answer. */
  invites: number;
  /** Letters of intent that are agreed on (`aligned`), or wait for the seller (`mine`) or the buyer (`theirs`). */
  letters: { name: string; state: "aligned" | "mine" | "theirs" }[];
  /** How many show the home at this address. */
  photos: number;
  /** Its ownership is confirmed, and has to be again for another address. */
  proof: boolean;
  /** The ones both have agreed on. */
  tours: { at: string; name: string }[];
  /** Buyers were invited to this address, so the seller says whether it only gets written right or is another home, which the photos and the bill do not fit. */
  which: boolean;
};

export const endsNothing = ({ chats, invites, proof, which }: Ending) => !chats && !invites && !proof && !which;

/** Goes back with the "yes", so nobody agrees to less than what then happens. */
export const agreedTo = ({ chats, invites, letters, photos, proof, tours, which }: Ending) =>
  JSON.stringify([chats, invites, letters.map(({ name, state }) => [name, state]), photos, proof, tours.map(({ at, name }) => [at, name]), which]);

const LETTERS = {
  aligned: { ends: "end", name: (who: string) => `the terms you and ${who} agreed on` },
  mine: { ends: "ends", name: (who: string) => `the LOI from ${who} that waits for your answer` },
  theirs: { ends: "ends", name: (who: string) => `the LOI that waits for ${who}'s answer` },
} as const;

/**
 * "1 chat ends, and with it the terms you and Amy agreed on. The buyer is told." What several people have agreed on gets
 * a line each. `other`: it becomes another home, instead of the same one with its address written right.
 */
export function endingLines({ chats, invites, letters, photos, proof, tours }: Ending, other = false) {
  const talks = [chats ? countOf(chats, "chat") : "", invites ? countOf(invites, "open invite") : ""].filter(Boolean).join(" and ");
  const isOne = chats + invites === 1;
  const things = [
    ...letters.map(({ name, state }) => ({ ends: LETTERS[state].ends, name: LETTERS[state].name(name) })),
    ...tours.map(({ at, name }) => ({ ends: "is cancelled", name: `the tour with ${name} on ${dateTime(at)}` })),
  ];
  const only = things.length === 1 ? `, and with ${isOne ? "it" : "them"} ${things[0]!.name}` : "";
  return [
    talks && `${talks} ${isOne ? "ends" : "end"}${only}. ${isOne ? "The buyer is" : "The buyers are"} told.`,
    ...(only ? [] : things.map(({ ends, name }) => `${name[0]!.toUpperCase()}${name.slice(1)} ${ends}.`)),
    proof && "Your ownership is checked again, with a bill for the new address.",
    other && photos ? `${photos === 1 ? "Its photo is" : `Its ${photos} photos are`} no longer shown.` : "",
  ].filter((line): line is string => Boolean(line));
}
