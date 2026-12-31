import type { Prisma } from "@liber/db";
import type { LoiRole } from "@liber/validators";
import type { LetterState } from "../../components/loi/types";

/** What stateOf() reads. */
export const stateSelect = {
  contractAt: true, currentRevision: { select: { responseDeadline: true, submittedByRole: true } }, currentSequence: true, fellThroughAt: true, saleClosedAt: true, status: true,
} as const satisfies Prisma.LoiNegotiationSelect;
type StateRow = Prisma.LoiNegotiationGetPayload<{ select: typeof stateSelect }>;

/** Where the letter stands for this side. Its time is up at the deadline, whether or not the clean-up has run. */
export function stateOf({ contractAt, currentRevision, fellThroughAt, saleClosedAt, status }: StateRow, role: LoiRole, now = new Date()): LetterState {
  switch (status) {
    case "AWAITING_BUYER_SUBMISSION": return "unsent";
    case "AWAITING_BUYER_RESPONSE":
    case "AWAITING_SELLER_RESPONSE":
      if (!currentRevision || currentRevision.responseDeadline <= now) return "expired";
      return currentRevision.submittedByRole === role ? "theirs" : "mine";
    case "TERMS_ALIGNED": return fellThroughAt ? "fell" : saleClosedAt ? "sold" : contractAt ? "contract" : "aligned";
    case "DECLINED": return "declined";
    case "WITHDRAWN": return "withdrawn";
    case "EXPIRED": return "expired";
    case "READ_ONLY": return "stopped";
  }
}

/** Nothing can happen in this letter any more, unless somebody begins a new one. */
export const isOver = (state: LetterState) => state === "declined" || state === "expired" || state === "fell" || state === "stopped" || state === "withdrawn";

/** The letters somebody may know of. A seller never learns that a buyer is writing one, or gave up before sending it. */
export const knownTo = (viewerId: string) => ({
  OR: [{ buyerUserId: viewerId }, { currentSequence: { gt: 0 }, sellerUserId: viewerId }],
}) satisfies Prisma.LoiNegotiationWhereInput;

/** The ones that belong into a list. A first letter counts while something is written in it, so opening and leaving it leaves no trace. */
export const listedFor = (viewerId: string) => ({
  AND: [knownTo(viewerId), { OR: [{ currentSequence: { gt: 0 } }, { drafts: { some: { ownerUserId: viewerId } }, status: "AWAITING_BUYER_SUBMISSION" }] }],
}) satisfies Prisma.LoiNegotiationWhereInput;
