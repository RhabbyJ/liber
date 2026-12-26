import { prisma, type Prisma } from "@liber/db";
import { LOI_CALCULATION_VERSION, readTerms, sameValue, type LoiTerms } from "@liber/validators";
import { carriedOver } from "../../components/loi/proposal";
import { AppError, notFound } from "../core/errors";
import { featureOn } from "../features";
import { knownTo } from "./state";
import { threadOf, type Thread } from "./thread";

export const draftSelect = { basedOnRevisionId: true, basedOnSequence: true, draftVersion: true, negotiationId: true, terms: true } as const satisfies Prisma.LoiDraftSelect;
export type Draft = Prisma.LoiDraftGetPayload<{ select: typeof draftSelect }>;
type SavedDraft = { terms: LoiTerms; version: number };

/** What somebody has written so far, on top of the version it is for now. */
export function continued({ letter, role, versions }: Thread, { basedOnRevisionId, basedOnSequence, negotiationId, terms: stored }: Draft) {
  const terms = readTerms(stored);
  const newest = versions.at(-1);
  if (!newest || (negotiationId === letter.id && basedOnSequence === letter.currentSequence)) return { carried: false, terms };
  const base = versions.find(({ id }) => id === basedOnRevisionId) ?? newest;
  return { carried: true, terms: carriedOver({ base: base.terms, draft: terms, newer: newest.terms, role }) };
}

/**
 * Keeps what somebody is writing, for them alone. `version` is the draft they had in front of them: when another tab or
 * device was faster, nothing is overwritten and the newer draft comes back instead. After it was discarded somewhere else it
 * begins again. No locks: when the letter itself changes in the same moment, the draft still says which version it was
 * written for, see continued().
 */
export async function saveDraft(ownerId: string, letterId: string, { sequence, terms, version }: { sequence: number; terms: LoiTerms; version: number }): Promise<{ newer: SavedDraft } | { version: number }> {
  const letter = await prisma.loiNegotiation.findFirst({
    select: {
      buyerUserId: true, conversation: { select: { loiNegotiations: { orderBy: { attempt: "desc" }, select: { id: true }, take: 1 } } }, conversationId: true,
      currentRevisionId: true, currentSequence: true, sellerUserId: true,
    },
    where: { AND: [knownTo(ownerId), { id: letterId }] },
  });
  if (!letter || !featureOn("LOI", letter.buyerUserId, letter.sellerUserId)) throw notFound();
  if (letter.currentSequence !== sequence || letter.conversation.loiNegotiations[0]!.id !== letterId) {
    throw new AppError("LETTER_CHANGED", "This letter changed while you were writing. Your changes are kept.", { status: 409 });
  }

  const mine = { negotiationId: letterId, ownerUserId: ownerId };
  const draftVersion = await nextNumber();
  const text = { basedOnRevisionId: letter.currentRevisionId, basedOnSequence: sequence, calculationVersion: LOI_CALCULATION_VERSION, draftVersion, schemaVersion: terms.schemaVersion, terms };
  const updated = await prisma.loiDraft.updateMany({ data: text, where: { ...mine, draftVersion: version } });
  if (updated.count) return { version: draftVersion };
  const created = await prisma.loiDraft.createMany({ data: { ...mine, ...text, ownerRole: letter.buyerUserId === ownerId ? "BUYER" : "SELLER" }, skipDuplicates: true });
  if (created.count) {
    await prisma.loiDraft.deleteMany({ where: { negotiation: { conversationId: letter.conversationId, id: { not: letterId } }, ownerUserId: ownerId } });
    return { version: draftVersion };
  }

  const saved = await prisma.loiDraft.findUniqueOrThrow({ select: draftSelect, where: { negotiationId_ownerUserId: mine } });
  const newer = { terms: continued(await threadOf(prisma, ownerId, { letterId }), saved).terms, version: saved.draftVersion };
  // The same words are no other draft: this request had come before, and its answer got lost.
  return sameValue(newer.terms, terms) ? { version: newer.version } : { newer };
}

/**
 * Throws away what somebody has written since the last version. `gone`: every draft up to this number is. `unsent`: there is no
 * version yet, so that was all of it.
 */
export async function discardDraft(ownerId: string, letterId: string): Promise<{ gone: number; unsent: boolean }> {
  const { letter: { conversationId }, versions } = await threadOf(prisma, ownerId, { letterId });
  await prisma.loiDraft.deleteMany({ where: { negotiation: { conversationId }, ownerUserId: ownerId } });
  return { gone: await nextNumber(), unsent: !versions.length };
}

/** One counter for every save of every draft: no number ever stands for two texts, and a later one is always higher. */
async function nextNumber() {
  const [{ next }] = await prisma.$queryRaw<[{ next: number }]>`SELECT nextval('public."LoiDraft_draftVersion_seq"')::integer AS next`;
  return next;
}
