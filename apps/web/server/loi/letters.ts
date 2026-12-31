import { prisma } from "@liber/db";
import { readTerms } from "@liber/validators";
import { changesOf } from "../../components/loi/proposal";
import type { LetterState } from "../../components/loi/types";
import { exactMoney } from "../../lib/format";
import type { Tx } from "../core/db";
import { featureOn } from "../features";
import { isOver, listedFor, stateOf, stateSelect } from "./state";
import { isCounter, versionsByLetter } from "./thread";

/** A letter of intent in one line, for the chat and the list of chats. */
export type LetterLine = {
  /** When the person whose turn it is has to answer, while they can. */
  deadline: string | null;
  href: string;
  id: string;
  /** "Your turn to answer", "Terms aligned" … as this person may know it. */
  label: string;
  /** In dollars. */
  price: number | null;
  tone: "good" | "info" | "wait";
  turn: "them" | "you" | null;
};

type Words = Pick<LetterLine, "label" | "tone" | "turn">;
const STATE_WORDS: Record<LetterState, Words> = {
  aligned: { label: "Terms aligned", tone: "good", turn: null },
  declined: { label: "Declined", tone: "info", turn: null },
  expired: { label: "Expired", tone: "info", turn: null },
  mine: { label: "Your turn to answer", tone: "wait", turn: "you" },
  stopped: { label: "Ended", tone: "info", turn: null },
  theirs: { label: "Waiting for an answer", tone: "info", turn: "them" },
  unsent: { label: "Not submitted yet", tone: "wait", turn: "you" },
  withdrawn: { label: "Withdrawn", tone: "info", turn: null },
};
const ON_HOLD: Words = { label: "On hold", tone: "wait", turn: null };

/** Why nothing goes on in a chat. A hold is lifted again, an end is for good. */
type Pause = "ENDED" | "HOLD";

/** The conversations among these where nothing goes on now. */
export async function pausesAmong(conversationIds: string[]): Promise<Map<string, Pause>> {
  if (!conversationIds.length) return new Map();
  const rows = await prisma.$queryRaw<{ id: string; pause: Pause }[]>`
    SELECT conversation_id::text AS id, CASE phase WHEN 'ENDED' THEN 'ENDED' ELSE 'HOLD' END AS pause
    FROM app_private.deals WHERE conversation_id = ANY (${conversationIds}::uuid[]) AND (phase = 'ENDED' OR hold IS NOT NULL)`;
  return new Map(rows.map(({ id, pause }) => [id, pause]));
}

/** A state in two or three words, for lists. A hold pauses what still waits for somebody, not what both agreed on. */
export const wordsFor = (state: LetterState, pause: Pause | undefined) => (pause === "HOLD" && STATE_WORDS[state].turn ? ON_HOLD : STATE_WORDS[state]);
/** Nothing comes of it any more. Terms both agreed on stay what they are, but the home goes to somebody else once the chat has ended. */
export const isPast = (state: LetterState, pause: Pause | undefined) => isOver(state) || pause === "ENDED";

/** The letters two people have come to, each exchange once. `rows` begin with the first attempts: later ones take their place. */
export const newestOf = <Row extends { buyerUserId: string; conversationId: string; sellerUserId: string }>(rows: Row[]) =>
  [...new Map(rows.filter(({ buyerUserId, sellerUserId }) => featureOn("LOI", buyerUserId, sellerUserId)).map((row) => [row.conversationId, row])).values()];

/** What a seller received for one home and is not over. `yourTurn` are the ones they can answer now, `onHold` the paused ones. */
export type HomeLetters = { onHold: number; open: number; yourTurn: number };

/** How many letters somebody has, for the links that lead there. `total` includes the finished ones. */
export async function letterCounts(viewerId: string): Promise<{ byHome: Map<string, HomeLetters>; open: number; total: number }> {
  const rows = await prisma.loiNegotiation.findMany({
    orderBy: { attempt: "asc" }, select: { ...stateSelect, buyerUserId: true, conversationId: true, propertyId: true, sellerUserId: true }, where: listedFor(viewerId),
  });
  const now = new Date();
  const letters = newestOf(rows);
  const pauses = await pausesAmong(letters.map(({ conversationId }) => conversationId));
  const open = letters.flatMap(({ buyerUserId, conversationId, propertyId, ...letter }) => {
    const [pause, state] = [pauses.get(conversationId), stateOf(letter, buyerUserId === viewerId ? "BUYER" : "SELLER", now)];
    return isPast(state, pause) ? [] : [{ isReceived: letter.sellerUserId === viewerId, propertyId, words: wordsFor(state, pause) }];
  });
  const byHome = new Map<string, HomeLetters>();
  for (const { propertyId, words: { label, turn } } of open.filter(({ isReceived }) => isReceived)) {
    const home = byHome.get(propertyId) ?? { onHold: 0, open: 0, yourTurn: 0 };
    byHome.set(propertyId, { onHold: home.onHold + (label === ON_HOLD.label ? 1 : 0), open: home.open + 1, yourTurn: home.yourTurn + (turn === "you" ? 1 : 0) });
  }
  return { byHome, open: open.length, total: letters.length };
}

/** The current letter of each of these conversations, for somebody who takes part in them. */
export async function lettersOf(viewerId: string, conversationIds: string[]): Promise<Map<string, LetterLine>> {
  if (!conversationIds.length) return new Map();
  const [letters, pauses] = await Promise.all([
    prisma.loiNegotiation.findMany({
      orderBy: { attempt: "asc" },
      select: { ...stateSelect, buyerUserId: true, conversationId: true, currentRevision: { select: { ...stateSelect.currentRevision.select, terms: true } }, id: true, sellerUserId: true },
      where: { AND: [listedFor(viewerId), { conversationId: { in: conversationIds } }] },
    }),
    pausesAmong(conversationIds),
  ]);
  const now = new Date();
  return new Map(newestOf(letters).map(({ conversationId, currentRevision, id, ...letter }) => {
    const words = wordsFor(stateOf({ ...letter, currentRevision }, letter.buyerUserId === viewerId ? "BUYER" : "SELLER", now), pauses.get(conversationId));
    const price = currentRevision && readTerms(currentRevision.terms).price;
    return [conversationId, {
      ...words, deadline: words.turn && currentRevision ? currentRevision.responseDeadline.toISOString() : null, href: `/negotiations/${id}`, id, price: price ? price / 100 : null,
    }];
  }));
}

/** What a line in a chat says about the version it is about. */
export type LineLetter = {
  /** For systemLine(): the terms of the version before once more, or a counter and not a letter. */
  about?: "again" | "counter";
  href: string;
  /** "$1,150,000" */
  price: string | null;
};

/**
 * For many lines of chats at once: the version each of them is about, by the line's `refId`. Lines of earlier versions of
 * LiberDoor only know the letter: they lead to the newest version, and name no price when it could have been another one. A
 * line whose letter this person may not see is missing.
 */
export async function lettersAt(viewerId: string, refs: string[]): Promise<Map<string, LineLetter>> {
  const wanted = [...new Set(refs)].map((ref) => [ref, ...ref.split(":")] as [ref: string, letterId: string, number?: string]);
  if (!wanted.length) return new Map();
  const versionsOf = await versionsByLetter(prisma, viewerId, wanted.map(([, letterId]) => letterId));
  return new Map(wanted.flatMap(([ref, letterId, number]): [string, LineLetter][] => {
    const versions = versionsOf.get(letterId) ?? [];
    if (!number && versions.length > 1) return [[ref, { href: `/negotiations/${letterId}`, price: null }]];
    const version = versions[Number(number ?? 1) - 1];
    if (!version) return [];
    const before = versions[version.number - 2];
    const isAgain = before?.ended?.how === "EXPIRED" && !changesOf(before.terms, version.terms).length;
    return [[ref, {
      about: isAgain ? "again" : isCounter(versions, version) ? "counter" : undefined,
      // The newest one is the page itself, where it can be answered, and where the version after it will appear.
      href: `/negotiations/${letterId}${version === versions.at(-1) ? "" : `?version=${version.number}`}`,
      price: version.terms.price ? exactMoney(version.terms.price / 100) : null,
    }]];
  }));
}

/**
 * The letters in these conversations that are not over, as their seller may know them: agreed on, or waiting for one of
 * the two. A letter the buyer has only begun is not in the answer. For what ends with a home, so it also works inside a
 * transaction.
 */
export async function openLetters(client: Pick<Tx, "loiNegotiation">, sellerId: string, conversationIds: string[]): Promise<{ conversationId: string; state: "aligned" | "mine" | "theirs" }[]> {
  if (!conversationIds.length) return [];
  const rows = await client.loiNegotiation.findMany({
    orderBy: { attempt: "asc" },
    select: { ...stateSelect, buyerUserId: true, conversationId: true, sellerUserId: true },
    where: { conversationId: { in: conversationIds }, currentSequence: { gt: 0 }, sellerUserId: sellerId },
  });
  const now = new Date();
  return newestOf(rows).flatMap(({ conversationId, ...letter }) => {
    const state = stateOf(letter, "SELLER", now);
    return state === "aligned" || state === "mine" || state === "theirs" ? [{ conversationId, state }] : [];
  });
}
