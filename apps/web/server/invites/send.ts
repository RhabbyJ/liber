import { Prisma } from "@liber/db";
import { INVITE_HOURS, INVITES_PER_DAY, inviteText, OPENINGS, type newInviteInput } from "@liber/validators";
import type { z } from "zod";
import { endTime } from "../../lib/format";
import { firstName } from "../../lib/person";
import { inTransaction, isUniqueViolation, type Tx } from "../core/db";
import { AppError } from "../core/errors";
import { dealNames, endDeals } from "../deals/deals";
import { requireIdentity } from "../identity/check";
import { notify } from "../notify/notify";
import { personSelect, publicPerson } from "../people";
import { invitesLeft, lockSender } from "./limits";

/**
 * Why an invite cannot be sent, by the code of the answer; NONE_LEFT is another one. All but ANSWERED are the database's
 * (invite_refusal and the trigger invite_admission). BUYER_GONE is also the answer when one of the two blocked the other:
 * nobody learns that from us.
 */
const REFUSALS = {
  ANSWERED: "This invite was answered already. Nothing was sent again.",
  BUYER_GONE: "This buyer isn't taking invites anymore. Nothing was sent.",
  DUPLICATE: "You already have an open invite with this buyer for this home.",
  HOME_NOT_READY: "This home isn't ready for invites yet. Finish verifying it, or choose another one.",
  SELLER_NOT_READY: "Your seller account has to be approved before you can invite buyers.",
} as const;

/** For this long the same words to the same buyer about the same home are the same press of the button. */
const AGAIN = 10 * 60_000;

const refused = (code: keyof typeof REFUSALS, cause?: unknown) => new AppError(code, REFUSALS[code], { cause, status: 409 });

/** Sends one invite from this seller to one buyer for one home, and tells the buyer. `name` is the buyer's first name. */
export function sendInvite(sellerId: string, { buyerProfileId, homeId, note, opening }: z.output<typeof newInviteInput>) {
  return inTransaction(async (tx) => {
    await lockSender(tx, sellerId);
    const buyer = await tx.buyerProfile.findUnique({ select: { user: { select: personSelect } }, where: { id: buyerProfileId } });
    if (!buyer) throw refused("BUYER_GONE");
    const name = firstName(publicPerson(buyer.user));

    // The browser asks again by itself when an answer got lost, and is told about the invite it has sent. When the buyer has
    // said no in the meantime it is not sent anew: nobody is asked twice for one press. One that was withdrawn is, and one
    // whose buyer has taken the no back.
    const sent = await tx.invite.findFirst({
      select: { conversation: { select: { id: true } }, endedAt: true, id: true },
      where: {
        buyerProfileId, openingNote: note ?? null, openingTemplateKey: opening, propertyId: homeId, sellerId, sentAt: { gt: new Date(Date.now() - AGAIN) },
        OR: [{ endedAt: null }, { endReason: { in: ["BLOCKED", "CLOSED_BY_BUYER", "DECLINED"] }, stillInterestedAt: null }],
      },
    });
    if (sent?.endedAt) throw refused("ANSWERED");
    if (sent) return { conversationId: sent.conversation!.id, inviteId: sent.id, name };

    await requireIdentity(tx, sellerId, "Verify your ID first, and then send this invite. What you wrote stays here.");
    const { left, nextAt } = await invitesLeft(sellerId, tx);
    if (!left) {
      throw new AppError("NONE_LEFT", `You sent ${INVITES_PER_DAY} invites in the last 24 hours. The next one is possible on ${endTime(nextAt!)}.`, { status: 429 });
    }

    const home = await tx.sellerProperty.findFirst({ select: { identityVersion: true }, where: { id: homeId, ownerUserId: sellerId } });
    if (!home) throw refused("HOME_NOT_READY");
    await endOverdue(tx, { buyerProfileId, homeId, sellerId });
    const sentAt = new Date();
    const expiresAt = new Date(sentAt.getTime() + INVITE_HOURS * 3_600_000);
    const { id } = await tx.invite.create({
      data: {
        buyerProfileId,
        expiresAt,
        message: inviteText({ name, note, opening }),
        openingNote: note,
        openingTemplateKey: opening,
        openingTemplateVersion: OPENINGS.find(({ value }) => value === opening)!.version,
        propertyId: homeId,
        propertyIdentityVersion: home.identityVersion,
        sellerId,
        sentAt,
      },
      select: { id: true },
    }).catch((error: unknown) => { throw refusalOf(error) ?? error; });

    const names = (await dealNames(tx, [id])).get(id)!;
    await notify(tx, "INVITE_RECEIVED", names.buyerId, { ...names, replyBy: endTime(expiresAt) });
    return { conversationId: names.conversationId, inviteId: id, name };
  });
}

/** An invite whose time is up makes room for the next one. The trigger would end it too, but without telling anybody. */
async function endOverdue(tx: Tx, { buyerProfileId, homeId, sellerId }: { buyerProfileId: string; homeId: string; sellerId: string }) {
  const overdue = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM public."Invite"
    WHERE "sellerId" = ${sellerId}::uuid AND "buyerProfileId" = ${buyerProfileId} AND "propertyId" = ${homeId}
      AND "endedAt" IS NULL AND "acceptedAt" IS NULL AND "expiresAt" <= timezone('utc', now())
    FOR NO KEY UPDATE`;
  await endDeals(tx, { actorId: null, inviteIds: overdue.map(({ id }) => id), reason: "EXPIRED" });
}

function refusalOf(error: unknown) {
  if (isUniqueViolation(error, "Invite_open_key")) return refused("DUPLICATE", error);
  const code = /Invite refused: ([A-Z_]+)/.exec(error instanceof Prisma.PrismaClientKnownRequestError ? `${error.message} ${JSON.stringify(error.meta)}` : String(error))?.[1];
  return code && Object.hasOwn(REFUSALS, code) ? refused(code as keyof typeof REFUSALS, error) : null;
}
