import type { DealRole, DealState, SystemEvent } from "../../lib/deal-text";
import type { HomeFacts } from "../../lib/home-facts";
import type { NextStep } from "../../lib/invite-next";
import type { Person } from "../../lib/person";
import type { Tour } from "../../lib/tour-times";
import type { Reminder } from "../../server/invites/remind";
import type { LetterLine, LineLetter } from "../../server/loi/letters";

// What the browser knows about chats. server/messaging builds these and leaves out what one side must not learn.

type ChatHome = Pick<HomeFacts,
  "address" | "baths" | "beds" | "city" | "id" | "isPast" | "isTest" | "lotSize" | "name" | "photos" | "price" | "squareFeet" | "state" | "type" | "zip">;

/** One chat, as the list and the top of the open one show it. */
export type Chat = {
  /** The buyer has replied, so there was more than an invite. */
  answered: boolean;
  archived: boolean;
  /** The reader has blocked the other person, here or somewhere else. */
  blocked: boolean;
  /** With its cover photo only. */
  home: ChatHome;
  /** Where the home opens: the buyer's invite, or the seller's own home. */
  homeHref: string;
  id: string;
  inviteId: string;
  /** The newest line in words. `you` when the reader wrote it, `they` when the other person did. The list is sorted by its time. */
  last: { at: string; text: string; they?: boolean; you: boolean };
  /** The number of the newest line. */
  lastSeq: number;
  letter: LetterLine | null;
  /** The buyer can begin a letter of intent: there is none, and the chat is open. */
  mayStartLetter: boolean;
  /** Changes when an admin removes or restores a line, so that lines already loaded are read again. */
  moderatedAt: string | null;
  muted: boolean;
  /** The newest line the other person caused, 0 when there is none. Unread while it lies after `readSeq`. */
  newsSeq: number;
  person: Person;
  /** The buyer's profile, for the seller. */
  profileId: string | null;
  /** Everything up to this line has been on the reader's screen, or they have written or done something after it. */
  readSeq: number;
  role: DealRole;
  sentAt: string;
  state: DealState;
  /** When they last toured the home, for a few days afterwards. */
  toured: string | null;
  /** The open ones: at most one proposal and one agreed tour. */
  tours: Tour[];
  /** What the other person has written after `readSeq`, up to 100, or 1 when they have only done something. 0 until the buyer has replied. */
  unread: number;
  /** When the reader last wrote here. */
  wroteAt: string | null;
};

/** One row of the list. A search says in which message it found the words, when it was there. */
export type ChatRow = Chat & { found?: { at: string; seq: number; text: string } };
export type ChatPage = {
  /** When the server read it. */
  at: string;
  /** With the first page of a tab: how many letters of intent this person has in all chats, and how many of them go on. */
  letters?: { open: number; total: number };
  /** With the same page: how many agreed tours lie ahead, and how many there are to see on the page about tours. */
  tours?: { ahead: number; total: number };
  /** Pass it as `after` for the next page. */
  next: string | null;
  rows: ChatRow[];
};

export type Line = {
  at: string;
  /** Who wrote or caused it. Null when nobody in particular did. */
  by: "me" | "them" | null;
  /** The id the reader's own browser gave it. */
  clientId?: string;
  /** For lines that say what happened. The tour or letter it is about is `ref`. */
  event?: SystemEvent;
  id: string;
  /** The invite the chat began with. */
  invite?: true;
  ref?: string;
  /** Taken out by an admin; the text is gone. */
  removed?: true;
  /** 1, 2, 3 … within the chat. */
  seq: number;
  text: string;
};

/** Part of a chat, oldest line first. */
export type Thread = {
  /** When the server read it. */
  at: string;
  chat: Chat;
  /** By `ref`: what the lines about letters of intent lead to. */
  letters: Record<string, LineLetter>;
  lines: Line[];
  /** There are more, further on in the direction that was asked for: older ones, or newer ones with `after`. */
  more: boolean;
  /**
   * Once it is over: what the seller can still offer this buyer. For the buyer that they can still tell the seller of their
   * interest, and otherwise whether other sellers find them.
   */
  next: NextStep | "ASK" | "FOUND" | "OFFLINE" | null;
  /** The seller's one reminder, while the buyer has not answered. */
  reminder: Reminder | null;
  /** Those the lines are about, as they are now, and the open ones. */
  tours: Tour[];
};
/** What a page read for its chat. Null when it is not one of this person's, undefined when reading failed. */
export type Brought = Thread | null | undefined;
