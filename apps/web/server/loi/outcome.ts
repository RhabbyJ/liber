import type { LoiOutcomeWord } from "@liber/validators";
import { isAgreed, type LetterState } from "../../components/loi/types";
import { firstName } from "../../lib/person";
import type { SessionUser } from "../authz";
import { inTransaction, type Tx } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { addSystemLine, endDeals, lockDeals, unfinishedDeals } from "../deals/deals";
import { holdHome, requireSellerWrites } from "../homes/lock";
import { notify } from "../notify/notify";
import { lockThread, namesFor, orSay, requireGoing } from "./change";
import { refOf } from "./thread";

const SAYS = {
  CONTRACT: { event: "LOI_CONTRACT", state: "contract" },
  FELL_THROUGH: { event: "LOI_FELL_THROUGH", state: "fell" },
  SALE_CLOSED: { event: "LOI_SALE_CLOSED", state: "sold" },
  TAKE_BACK: { event: "LOI_CORRECTED_OUTCOME", state: null },
} as const;

/** `was`: how it stood on the page where the button was. Something the other one has said since is read first. */
type Said = { letterId: string; say: LoiOutcomeWord; was: LetterState };

/**
 * What becomes of the terms both agreed on. The contract, escrow and the closing happen elsewhere, so one of the two says it
 * here, and the other one is told and can take it back, except that it fell through: that only takes back who said it. LiberDoor
 * checks none of it. Whoever says something only changes what is theirs: when a seller says that the sale has closed, the home
 * goes to their archive, and with it everything that is still open about it ends. A buyer who says so changes nothing of the
 * seller's.
 */
export async function sayOutcome(user: SessionUser, { letterId, say, was }: Said): Promise<{ /** The home went to the archive with it. */ isAway: boolean; state: LetterState; who: string }> {
  return inTransaction(async (tx) => {
    const sold = say === "SALE_CLOSED" ? await holdSold(tx, user, letterId) : null;
    const { deal, state, thread: { letter, letters, role, versions } } = await lockThread(tx, user.id, letterId);
    const { about, other: who } = await namesFor(tx, letter, role);
    const changed = () => conflict(`${firstName({ name: who })} just changed this. Here is how it stands now.`);
    if (letter.id !== letterId) await orSay("Nothing was changed.", async () => { throw changed(); });
    if (!isAgreed(state) && state !== "fell") throw notFound();
    const { event, state: wanted } = SAYS[say];
    // The same press once more, or both at once. A seller still has the home to put away after a buyer has said it.
    if (state === wanted && (!sold || sold.isAway)) return { isAway: Boolean(sold), state, who };

    await orSay("Nothing was changed.", async () => {
      requireGoing(deal, who, { evenOnHold: true });
      if (state !== was) throw changed();
      // After the closing there is no contract to tell of: that would put one's own name under what the other one said.
      // A sale takes two: whoever is out of it cannot be brought back by the other one.
      if (say === "TAKE_BACK" && state === "fell" && letter.outcomeByUserId !== user.id) throw conflict(`Only ${firstName({ name: who })} can take that back. You can write in the chat.`);
      if (say === "TAKE_BACK" ? state === "aligned" : state === "fell" || (say === "CONTRACT" && state === "sold")) throw notFound();
    });

    const now = new Date();
    const dates = change(say, state, now);
    await tx.loiNegotiation.update({ data: { ...dates, outcomeByUserId: user.id }, select: { id: true }, where: { id: letter.id } });
    // What the bell still asks this person is answered, read or not.
    await tx.notification.deleteMany({ where: { about: letter.conversationId, OR: [{ readAt: null, type: "LOI_CHECK_IN" }, ...(sold ? [{ type: { in: ["LOI_CHECK_IN", "LOI_SALE_CLOSED"] } }] : [])], userId: user.id } });
    const line = await addSystemLine(tx, letter.conversationId, event, user.id, refOf(letter.id, versions.length));
    const facts = { ...about, exchangeId: letters[0]!.id, line, negotiationId: letter.id };
    if (say === "TAKE_BACK") await notify(tx, event, deal.otherId, { ...facts, was: state });
    else await notify(tx, SAYS[say].event, deal.otherId, { ...facts, selling: role === "BUYER" });
    if (sold) {
      // After the letter says so: whoever bought the home does not read that it is no longer available.
      await endDeals(tx, { actorId: user.id, inviteIds: sold.inviteIds, reason: "HOME_ARCHIVED" });
      await tx.sellerProperty.update({ data: { archivedAt: now }, select: { id: true }, where: { id: sold.homeId } });
    }
    const { contractAt, saleClosedAt } = { ...letter, ...dates };
    return { isAway: Boolean(sold), state: wanted ?? (saleClosedAt ? "sold" : contractAt ? "contract" : "aligned"), who };
  });
}

type Dates = { contractAt?: Date | null; fellThroughAt?: Date | null; saleClosedAt?: Date | null };

/** Taking something back leads one step back: from the closing to the contract, from an end to where it stood before. */
function change(say: LoiOutcomeWord, state: LetterState, now: Date): Dates {
  switch (say) {
    case "CONTRACT": return { contractAt: now };
    case "FELL_THROUGH": return { fellThroughAt: now, saleClosedAt: null };
    case "SALE_CLOSED": return { saleClosedAt: now };
    case "TAKE_BACK": return state === "fell" ? { fellThroughAt: null } : state === "sold" ? { saleClosedAt: null } : { contractAt: null };
  }
}

/** For its seller: the home and everything open about it, held still before the letter, in the order everybody takes. Null for its buyer. */
async function holdSold(tx: Tx, user: SessionUser, letterId: string) {
  const letter = await tx.loiNegotiation.findFirst({ select: { propertyId: true }, where: { id: letterId, sellerUserId: user.id } });
  if (!letter) return null;
  requireSellerWrites(user);
  const { archivedAt, id: homeId } = await holdHome(tx, user.id, letter.propertyId);
  const inviteIds = await unfinishedDeals(tx, { propertyId: homeId });
  await lockDeals(tx, inviteIds);
  return { homeId, inviteIds, isAway: archivedAt !== null };
}
