import type { Line } from "./chat";
import { dayOf, timeOf } from "./clock";
import { isFewEmoji } from "./emoji";
import type { Problem } from "./request";

/** A message of the reader's that is not on the server yet, as far as this browser knows. */
export type Outgoing = {
  at: string;
  /** The same for every try, so that the message exists once however often it is sent. */
  clientId: string;
  /** Why it was not sent. While this is empty it is on its way. */
  error?: Problem;
  /** Another page has said that it was not sent, since LiberDoor was loaded here. */
  said?: boolean;
  /** They have read in its chat that it was not sent. */
  seen?: boolean;
  text: string;
};

/** What somebody wrote. Messages of one person within one minute belong together. */
export type Bubble = {
  at: string;
  /** The first of those that belong together, and the last. */
  begins: boolean;
  by: "me" | "them";
  /** A few emoji and nothing else. */
  emoji: boolean;
  ends: boolean;
  /** The same person wrote before this, more than a minute earlier. */
  follows: boolean;
  key: string;
  kind: "bubble";
  line?: Line;
  outgoing?: Outgoing;
  text: string;
};
/** What stands below each other in a conversation. */
export type Item =
  | Bubble
  | { at: string; key: string; kind: "day" }
  | { key: string; kind: "event" | "invite" | "tour"; line: Line }
  | { key: string; kind: "new" };

/**
 * Puts days between the lines and says which messages belong together. `newFrom` is the first line that was new when the
 * conversation was opened. A message on its way has the key it keeps once it has arrived, so nothing on the screen is
 * replaced.
 */
export function arrange(lines: Line[], outgoing: Outgoing[], { newFrom, zone }: { newFrom?: number; zone: string }): Item[] {
  const items: Item[] = [];
  const arrived = new Set(lines.flatMap(({ clientId }) => clientId ?? []));
  let day = -Infinity;

  // Two people can write in the same moment at midnight, so a line may be a little older than the one above it. A day
  // that is over does not begin again.
  function enter(at: string) {
    const next = dayOf(at, zone);
    if (next <= day) return;
    items.push({ at, key: `day-${next}`, kind: "day" });
    day = next;
  }

  function say(message: Pick<Bubble, "at" | "by" | "key" | "line" | "outgoing" | "text">) {
    const last = items.at(-1);
    const before = last?.kind === "bubble" && last.by === message.by ? last : null;
    const joins = before !== null && timeOf(before.at, zone) === timeOf(message.at, zone);
    if (joins) before.ends = false;
    items.push({ ...message, begins: !joins, emoji: isFewEmoji(message.text), ends: true, follows: before !== null && !joins, kind: "bubble" });
  }

  for (const line of lines) {
    enter(line.at);
    if (line.seq === newFrom) items.push({ key: "new", kind: "new" });
    if (line.event) items.push({ key: line.id, kind: line.event === "TOUR_PROPOSED" ? "tour" : "event", line });
    else if (line.invite) items.push({ key: line.id, kind: "invite", line });
    else if (line.by) say({ at: line.at, by: line.by, key: line.clientId ?? line.id, line, text: line.text });
  }
  for (const one of outgoing) {
    if (arrived.has(one.clientId)) continue;
    // Whatever this browser's clock says, it comes after everything that is there.
    const at = lines.length && one.at < lines.at(-1)!.at ? lines.at(-1)!.at : one.at;
    enter(at);
    say({ at, by: "me", key: one.clientId, outgoing: one, text: one.text });
  }
  return items;
}

/** The last one that fits. */
export function lastOf<T>(list: T[], fits: (one: T) => boolean): T | undefined {
  for (let index = list.length - 1; index >= 0; index -= 1) if (fits(list[index]!)) return list[index];
}

/** Lines by their number, each of them once. The later copy wins: an admin may have removed its text. */
export function mergeLines(earlier: Line[], later: Line[]) {
  const bySeq = new Map([...earlier, ...later].map((line) => [line.seq, line]));
  return [...bySeq.values()].sort((one, other) => one.seq - other.seq);
}
