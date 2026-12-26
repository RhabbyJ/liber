import { inTransaction } from "../core/db";
import { addSystemLine } from "../deals/deals";
import { notify } from "../notify/notify";
import { doneBefore, lockThread, namesFor, notNow, orSay, requireGoing, requireSeen, type Seen } from "./change";
import { requirePreApproval } from "./evidence";
import { isCounter, refOf } from "./thread";

const ENDS = {
  agree: { event: "TERMS_ALIGNED", failed: "Nothing was agreed.", tell: "LOI_AGREED", turn: "mine" },
  decline: { event: "DECLINED", failed: "The letter was not declined.", tell: "LOI_DECLINED", turn: "mine" },
  withdraw: { event: "WITHDRAWN", failed: "The letter was not withdrawn.", tell: "LOI_WITHDRAWN", turn: "theirs" },
} as const;

/**
 * The three ways one person ends a letter: agreeing to the version they were sent, declining it, or taking back their own.
 * Drafts stay as they are: what somebody had written can begin the next letter.
 */
export function endLetter(userId: string, how: keyof typeof ENDS, seen: Seen): Promise<{ who: string }> {
  const { event, failed, tell, turn } = ENDS[how];
  return inTransaction(async (tx) => {
    const locked = await lockThread(tx, userId, seen.letterId);
    const { deal, state, thread } = locked;
    const { letter, role, versions } = thread;
    const { about, other: who } = await namesFor(tx, letter, role);
    if (await doneBefore(tx, letter, { actionId: seen.actionId, by: userId, types: [event] })) return { who };

    const version = await orSay(failed, async () => {
      requireSeen(thread, seen, who);
      if (state !== turn) throw notNow(locked, who);
      requireGoing(deal, who, { evenOnHold: how !== "agree" });
      const newest = versions.at(-1)!;
      if (how === "agree" && role === "BUYER") await requirePreApproval(tx, userId, newest.terms);
      return newest;
    });

    await tx.loiNegotiation.update({ data: { closedAt: new Date(), closedReason: event, status: event }, select: { id: true }, where: { id: letter.id } });
    await tx.loiEvent.create({
      data: { actorRole: role, actorUserId: userId, clientActionId: seen.actionId, negotiationId: letter.id, revisionId: letter.currentRevisionId, type: event }, select: { id: true },
    });
    await addSystemLine(tx, letter.conversationId, tell, userId, refOf(letter.id, version.number));
    await notify(tx, tell, deal.otherId, { ...about, counter: isCounter(versions, version), exchangeId: versions[0]!.letterId, negotiationId: letter.id, revision: letter.currentSequence });
    return { who };
  });
}
