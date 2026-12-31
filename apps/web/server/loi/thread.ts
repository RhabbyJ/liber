import type { Prisma, prisma } from "@liber/db";
import { readTerms, type LoiRole, type LoiTerms } from "@liber/validators";
import { notFound } from "../core/errors";
import { featureOn } from "../features";
import { knownTo, stateSelect } from "./state";

/**
 * Everything two people wrote each other about one home: one letter after the other, each with its versions. When a letter
 * was declined, withdrawn, corrected or ran out of time, the next version opens a new letter in the database. For people
 * it is one exchange with one count, so everything outside this folder's transactions reads it through here.
 *
 * What is in here is for the server only: `stored` holds the sums of both sides.
 */
const letterSelect = {
  ...stateSelect,
  attempt: true, buyerUserId: true, closedAt: true, conversationId: true, currentRevisionId: true, id: true, inviteId: true, outcomeByUserId: true, propertyId: true,
  propertyIdentityVersion: true, propertySnapshot: true, sellerContact: true, sellerUserId: true,
  events: { orderBy: { createdAt: "desc" }, select: { metadata: true }, take: 1, where: { type: "WITHDRAWN" } },
  revisions: { orderBy: { sequence: "asc" }, select: { computedSummary: true, id: true, responseDeadline: true, sequence: true, submittedAt: true, submittedByRole: true, terms: true } },
} as const satisfies Prisma.LoiNegotiationSelect;
export type Letter = Prisma.LoiNegotiationGetPayload<{ select: typeof letterSelect }>;

/** What became of a version. ANSWERED is a counter, FELL what both had agreed on and nothing came of, REPLACED a correction by its author, STOPPED an end from outside the letter. */
export type Ending = "AGREED" | "ANSWERED" | "DECLINED" | "EXPIRED" | "FELL" | "REPLACED" | "STOPPED" | "WITHDRAWN";
export type Version = {
  author: LoiRole;
  deadline: Date;
  /** Null while it waits for an answer. */
  ended: { at: Date; how: Ending } | null;
  id: string;
  letterId: string;
  /** Counted through the whole exchange. */
  number: number;
  sentAt: Date;
  sequence: number;
  /** The result as it was calculated then, see readMoney(). */
  stored: Prisma.JsonValue;
  terms: LoiTerms;
};
export type Thread = { letter: Letter; letters: Letter[]; role: LoiRole; versions: Version[] };

type Reader = Pick<typeof prisma, "loiNegotiation">;
const read = (client: Reader, where: Prisma.LoiNegotiationWhereInput): Promise<Letter[]> => client.loiNegotiation.findMany({ orderBy: { attempt: "asc" }, select: letterSelect, where });
const besides = (letterIds: string[]) => ({ conversation: { loiNegotiations: { some: { id: { in: letterIds } } } } }) satisfies Prisma.LoiNegotiationWhereInput;

/** The exchange a letter belongs to, or the same "not found" for a stranger, a missing letter and one the other person has not sent. */
export async function threadOf(client: Reader, viewerId: string, { letterId }: { letterId: string }): Promise<Thread> {
  const letters = await read(client, { AND: [knownTo(viewerId), besides([letterId])] });
  const letter = letters.at(-1);
  if (!letter || !featureOn("LOI", letter.buyerUserId, letter.sellerUserId) || !letters.some(({ id }) => id === letterId)) throw notFound();
  return { letter, letters, role: letter.buyerUserId === viewerId ? "BUYER" : "SELLER", versions: versionsOf(letters) };
}

/** By letter, the versions of the exchange it belongs to. Letters this person may not know of are missing. */
export async function versionsByLetter(client: Reader, viewerId: string, letterIds: string[]): Promise<Map<string, Version[]>> {
  const exchanges = new Map<string, Letter[]>();
  for (const letter of await read(client, { AND: [knownTo(viewerId), besides(letterIds)] })) {
    if (featureOn("LOI", letter.buyerUserId, letter.sellerUserId)) exchanges.set(letter.conversationId, [...(exchanges.get(letter.conversationId) ?? []), letter]);
  }
  return new Map([...exchanges.values()].flatMap((letters) => {
    const versions = versionsOf(letters);
    return letters.map(({ id }) => [id, versions] as const);
  }));
}

/** Every version in a conversation, for what the server does by itself. */
export const versionsIn = async (client: Reader, conversationId: string) => versionsOf(await read(client, { conversationId }));

function versionsOf(letters: Letter[], now = new Date()) {
  const versions: Version[] = [];
  for (const letter of letters) {
    for (const { computedSummary, id, responseDeadline, sequence, submittedAt, submittedByRole, terms } of letter.revisions) {
      // When a seller begins again, the new letter opens with the buyer's version it answers, at its old time. It counts once.
      if (versions.some(({ sentAt }) => sentAt.getTime() === submittedAt.getTime())) continue;
      const answer = letter.revisions.find((revision) => revision.sequence === sequence + 1);
      versions.push({
        author: submittedByRole, deadline: responseDeadline, ended: answer ? { at: answer.submittedAt, how: "ANSWERED" } : endOf(letter, responseDeadline, now),
        id, letterId: letter.id, number: versions.length + 1, sentAt: submittedAt, sequence, stored: computedSummary, terms: readTerms(terms),
      });
    }
  }
  return versions;
}

function endOf({ closedAt, events, fellThroughAt, status }: Letter, deadline: Date, now: Date): Version["ended"] {
  const at = closedAt ?? deadline;
  switch (status) {
    case "TERMS_ALIGNED": return fellThroughAt ? { at: fellThroughAt, how: "FELL" } : { at, how: "AGREED" };
    case "DECLINED": return { at, how: "DECLINED" };
    case "EXPIRED": return { at: deadline, how: "EXPIRED" };
    case "READ_ONLY": return { at, how: "STOPPED" };
    case "WITHDRAWN": return { at, how: (events[0]?.metadata as { corrected?: boolean } | undefined)?.corrected ? "REPLACED" : "WITHDRAWN" };
    default: return deadline <= now ? { at: deadline, how: "EXPIRED" } : null;
  }
}

/** Only buyers begin. A correction is what the version it replaces was. */
export function isCounter(versions: Version[], { author, number }: Pick<Version, "author" | "number">): boolean {
  const before = versions[number - 2];
  return author === "SELLER" || before?.ended?.how === "ANSWERED" || (before?.ended?.how === "REPLACED" && isCounter(versions, before));
}

/** What a line in the chat keeps, so that it leads to this version and not to the newest: see lettersAt(). */
export const refOf = (letterId: string, number: number) => `${letterId}:${number}`;

/**
 * The version a reader compares with: the last one of the other side, which this one answers. A correction is held against
 * it too, or a change made in the version it replaced would go unnoticed. Null for a first letter.
 */
export function answered(versions: Version[], version: Version): Version | null {
  const earlier = versions.filter(({ number }) => number < version.number);
  return earlier.filter(({ author }) => author !== version.author).at(-1) ?? earlier.at(-1) ?? null;
}
