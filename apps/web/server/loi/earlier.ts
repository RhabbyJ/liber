import { prisma, type Prisma } from "@liber/db";
import { EMPTY_TERMS, readTerms, reusablePart, sameValue, type LoiKey, type LoiRole, type LoiTerms, type ReusableTerms } from "@liber/validators";
import { homeFromSnapshot } from "../homes/facts";
import { personSelect, publicPerson } from "../people";
import { threadOf } from "./thread";

/** A letter somebody has sent before, as far as its terms can be used again. */
export type EarlierLetter = {
  home: string;
  id: string;
  sentAt: string;
  terms: ReusableTerms;
  /** Whom it went to. A seller answers several buyers about one home. */
  to: string;
};

const MOST = 10;
/** Where a term is somebody's own words. */
const WORDS = ["costsNote", "excluded", "exclusions", "included", "special"] as const satisfies LoiKey[];

/** The other exchanges in which this person has sent something on the same side. */
const others = (viewerId: string, conversationId: string, role: LoiRole) => ({
  ...(role === "BUYER" ? { buyerUserId: viewerId } : { sellerUserId: viewerId }), conversationId: { not: conversationId }, revisions: { some: { submittedByRole: role } },
}) satisfies Prisma.LoiNegotiationWhereInput;

export const hasEarlier = async (viewerId: string, conversationId: string, role: LoiRole) =>
  (await prisma.loiNegotiation.findFirst({ select: { id: true }, where: others(viewerId, conversationId, role) })) !== null;

/** The newest version somebody sent in each of their last ten other exchanges. Only that person's own terms are in it. */
export async function earlierLetters(viewerId: string, letterId: string): Promise<{ letters: EarlierLetter[]; more: boolean }> {
  const { letter: { conversationId: here }, role } = await threadOf(prisma, viewerId, { letterId });
  const exchanges = await prisma.loiNegotiation.groupBy({
    _max: { updatedAt: true }, by: ["conversationId"], orderBy: { _max: { updatedAt: "desc" } }, take: MOST + 1, where: others(viewerId, here, role),
  });
  const person = { select: personSelect } as const;
  const rows = await prisma.loiNegotiation.findMany({
    orderBy: { attempt: "asc" },
    select: {
      buyer: person, conversationId: true, propertyId: true, propertySnapshot: true, seller: person,
      revisions: { orderBy: { sequence: "asc" }, select: { id: true, submittedAt: true, submittedByRole: true, terms: true } },
    },
    where: { conversationId: { in: exchanges.slice(0, MOST).map(({ conversationId }) => conversationId) } },
  });
  const letters = exchanges.slice(0, MOST).map(({ conversationId }): EarlierLetter => {
    const exchange = rows.filter((row) => row.conversationId === conversationId);
    const versions = exchange.flatMap(({ revisions }) => revisions).map((version) => ({ ...version, terms: readTerms(version.terms) }));
    const newest = versions.filter(({ submittedByRole }) => submittedByRole === role).at(-1)!;
    const { buyer, propertyId, propertySnapshot, seller } = exchange.at(-1)!;
    return {
      home: homeFromSnapshot(propertyId, propertySnapshot).name, id: newest.id, sentAt: newest.submittedAt.toISOString(),
      terms: reusablePart(withoutTheirs(newest.terms, versions, role)), to: publicPerson(role === "BUYER" ? seller : buyer).name,
    };
  });
  return { letters: letters.sort((a, b) => b.sentAt.localeCompare(a.sentAt)), more: exchanges.length > MOST };
}

/**
 * Without every text the other person has ever put something into, however much was added to it since. That was said to
 * one person about one home, so it goes into no other letter.
 */
function withoutTheirs(terms: LoiTerms, versions: { submittedByRole: LoiRole; terms: LoiTerms }[], role: LoiRole): LoiTerms {
  const isTheirs = (key: LoiKey) => versions.some((version, at) => {
    const [says, said] = [version.terms[key], (versions[at - 1]?.terms ?? EMPTY_TERMS)[key]];
    return version.submittedByRole !== role && !sameValue(says, EMPTY_TERMS[key]) && !sameValue(says, said);
  });
  return Object.assign({ ...terms }, ...WORDS.filter(isTheirs).map((key) => ({ [key]: EMPTY_TERMS[key] }))) as LoiTerms;
}
