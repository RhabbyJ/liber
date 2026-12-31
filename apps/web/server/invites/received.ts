import { prisma } from "@liber/db";
import type { Chat } from "../../components/messaging/chat";
import type { DealState } from "../../lib/deal-text";
import type { HomeFacts } from "../../lib/home-facts";
import { matchHome, type MatchLine } from "../../lib/match";
import type { Person } from "../../lib/person";
import { areasOfHomes, liesIn } from "../areas/home-areas";
import { buyerWishes, wishesSelect } from "../buyers/facts";
import { notFound } from "../core/errors";
import { dealState, findMyDeal } from "../deals/deals";
import { homeSelect } from "../homes/facts";
import { showsId } from "../identity/checked";
import { chatsOf } from "../messaging/chats";
import { chatsOn } from "../messaging/deal";
import { lineFor, lineSelect } from "../messaging/lines";
import { personSelect, publicPerson } from "../people";
import { homeForBuyer } from "./home";
import { afterEnd, type AfterEnd } from "./interest";

/** One invite as the invited buyer sees it on its own page. */
export type ReceivedInvite = AfterEnd & {
  /** This buyer has blocked the seller. */
  blocked: boolean;
  /** The conversation once they replied: what is planned, and what is new. Null while messaging is off. */
  chat: Chat | null;
  /** Messaging can be switched off. Then there is nothing to reply with. */
  chats: boolean;
  conversationId: string;
  /** How the home compares with their wishes. Empty once the invite is over. */
  fit: MatchLine[];
  /** Whether they may still see the listing itself. */
  full: boolean;
  home: HomeFacts;
  id: string;
  /** Stripe has checked the seller's ID. */
  idVerified: boolean;
  /** What the seller wrote. */
  message: string;
  /** What this buyer wrote down for themselves. */
  note: string;
  /** Whether sellers can invite them at all: their own profile is published. */
  online: boolean;
  /** That line of the chat, for reporting it. */
  openingId: string;
  /** The seller asked once more. */
  reminder: { at: string; text: string } | null;
  /** They accepted it at some point, so there is a conversation to go back to. */
  replied: boolean;
  seller: Person;
  sentAt: string;
  state: DealState;
  /** The newest line the seller wrote, while this buyer has not seen it. */
  unseen: number | null;
};

/** Somebody else's invite gets the same answer as one that does not exist. */
export async function receivedInvite(buyerId: string, inviteId: string): Promise<ReceivedInvite> {
  const deal = await findMyDeal(prisma, buyerId, { inviteId });
  if (deal.role !== "BUYER") throw notFound();
  const { buyerProfileId, conversationId, homeVersion, propertyId } = deal;
  const [invite, conversation, profile, areas, chats, block, after, idVerified] = await Promise.all([
    prisma.invite.findUniqueOrThrow({ select: { buyerNote: true, property: { select: homeSelect }, seller: { select: personSelect } }, where: { id: inviteId } }),
    prisma.conversation.findUniqueOrThrow({
      select: {
        messages: { orderBy: { seq: "asc" }, select: lineSelect, take: 2, where: { kind: { in: ["GUIDED", "INVITE"] }, senderUserId: deal.sellerId } },
        participants: { select: { lastReadSeq: true, newsSeq: true }, where: { userId: buyerId } }, propertySnapshot: true,
      },
      where: { id: conversationId },
    }),
    prisma.buyerProfile.findUniqueOrThrow({ select: { ...wishesSelect, hiddenAt: true, status: true }, where: { id: buyerProfileId } }),
    areasOfHomes(prisma, [propertyId]),
    deal.phase === "OPEN" ? chatsOf(buyerId, [conversationId]) : null,
    prisma.userBlock.findFirst({ select: { createdAt: true }, where: { blockedUserId: deal.sellerId, blockerUserId: buyerId } }),
    afterEnd(prisma, inviteId),
    showsId(prisma, deal.sellerId),
  ]);
  const state = dealState(deal);
  const { full, home } = homeForBuyer(invite.property, { shown: deal.homeShown, snapshot: conversation.propertySnapshot, version: homeVersion });
  const wishes = buyerWishes(profile);
  const replied = deal.acceptedAt !== null;
  // The seller's words come from the conversation, where LiberDoor may have removed them. Before a reply the only other
  // prepared line can be the reminder; afterwards everything is said in the conversation.
  const [opening, reminder] = conversation.messages.map((line) => lineFor(line, buyerId, deal.otherId));
  const { lastReadSeq, newsSeq } = conversation.participants[0]!;
  return {
    ...after,
    blocked: block !== null,
    chat: chats?.get(conversationId) ?? null,
    chats: chatsOn(deal),
    conversationId,
    fit: state.kind === "ended" ? [] : matchHome({ ...home, inArea: liesIn(areas.get(propertyId), wishes.areas) }, wishes),
    full,
    home,
    id: inviteId,
    idVerified,
    message: opening!.text,
    note: invite.buyerNote ?? "",
    online: profile.status === "ACTIVE" && !profile.hiddenAt,
    openingId: opening!.id,
    reminder: !replied && reminder ? { at: reminder.at, text: reminder.text } : null,
    replied,
    seller: publicPerson(invite.seller),
    sentAt: deal.sentAt.toISOString(),
    state,
    unseen: !replied && newsSeq > lastReadSeq ? newsSeq : null,
  };
}
