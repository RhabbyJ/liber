import { prisma, Prisma } from "@liber/db";
import type { Chat } from "../../components/messaging/chat";
import { nextSteps } from "../../components/messaging/next-step";
import type { DealRole, DealState } from "../../lib/deal-text";
import { TIME_ZONE } from "../../lib/format";
import type { HomeFacts } from "../../lib/home-facts";
import { PARTS, type Asked, type Part } from "../../lib/invite-list";
import { matchHome, type MatchLine } from "../../lib/match";
import type { Person } from "../../lib/person";
import { areasOfHomes, liesIn } from "../areas/home-areas";
import { buyerWishes, wishesSelect } from "../buyers/facts";
import { dealsOf, dealState, waitingInviteCount } from "../deals/deals";
import { homeSelect } from "../homes/facts";
import { chatsOf } from "../messaging/chats";
import { chatsOn } from "../messaging/deal";
import { lineFor, lineSelect } from "../messaging/lines";
import { personSelect, publicPerson } from "../people";
import { homeFor, lineHome, type LineHome } from "./home";

/** One invite in a list, as one of its two people sees it. */
export type InviteRow = {
  buyerProfileId: string;
  /** What goes on in its chat: only once they are in contact, and only while messaging is on. */
  chat: Chat | null;
  /** Whether there is a chat to open. Messaging can be switched off. */
  chats: boolean;
  conversationId: string;
  /** For the buyer: how the home compares with their wishes. Empty once the invite is over, and for the seller. */
  fit: MatchLine[];
  home: LineHome;
  id: string;
  /** What the seller wrote, as the chat shows it: LiberDoor may have removed it there. */
  message: string;
  /** The other person. */
  person: Person;
  seen: boolean;
  sentAt: string;
  state: DealState;
};

/** One part of somebody's invites, and how many there are in each. */
export type InviteList = { counts: Record<Part, number>; part: Part; rows: InviteRow[] };

/** How many are shown at first, and how many more every press on "Show more" brings. */
export const STEP = 20;

/** Somebody's invites, received or sent. Without `show` it is the part where something waits for them. */
export async function inviteList(viewerId: string, role: DealRole, { homeId, show, steps }: Asked): Promise<InviteList> {
  const counting = countsOf(viewerId, role, homeId);
  const read = async (part: Part): Promise<InviteList> => {
    const [counts, rows] = await Promise.all([counting, rowsOf(viewerId, role, { homeId, part, steps })]);
    return { counts, part, rows };
  };
  if (show) return read(show);
  const counts = await counting;
  // Waiting invites wait for the buyer. What waits for a seller is in a chat.
  const chats = role === "SELLER" && counts.open ? await read("open") : null;
  if (chats && (!counts.waiting || chats.rows.some(({ chat }) => chat && awaitsReader(chat)))) return chats;
  return read(PARTS.find(({ part }) => counts[part])?.part ?? "waiting");
}

/** Something new in it, or a step that is this person's. */
const awaitsReader = (chat: Chat) => (chat.unread > 0 && !chat.muted) || nextSteps(chat, new Date(), TIME_ZONE).some(({ tone }) => tone === "wait");

const partOf = Prisma.sql`CASE deal.phase WHEN 'ENDED' THEN 'past' WHEN 'WAITING' THEN 'waiting' ELSE 'open' END`;
/** Whose deals they are, for a query over app_private.deals called deal. */
export const mine = (viewerId: string, role: DealRole, homeId?: string) => Prisma.sql`
  ${role === "BUYER" ? Prisma.sql`deal.buyer_id` : Prisma.sql`deal.seller_id`} = ${viewerId}::uuid ${homeId ? Prisma.sql`AND deal.property_id = ${homeId}` : Prisma.empty}`;

async function countsOf(viewerId: string, role: DealRole, homeId?: string): Promise<Record<Part, number>> {
  const rows = await prisma.$queryRaw<{ count: number; part: Part }[]>`
    SELECT ${partOf} AS part, count(*)::integer AS count FROM app_private.deals deal WHERE ${mine(viewerId, role, homeId)} GROUP BY 1`;
  return { open: 0, past: 0, waiting: 0, ...Object.fromEntries(rows.map(({ count, part }) => [part, count])) };
}

/** The ones that run out first, those on hold after them; the liveliest chats; the latest endings. */
const ORDER: Record<Part, Prisma.Sql> = {
  open: Prisma.sql`conversation."lastMessageAt" DESC`,
  past: Prisma.sql`coalesce(invite."endedAt", invite."expiresAt") DESC`,
  waiting: Prisma.sql`deal.hold IS NOT NULL, invite."expiresAt"`,
};

async function rowsOf(viewerId: string, role: DealRole, { homeId, part, steps }: { homeId?: string; part: Part; steps: number }): Promise<InviteRow[]> {
  const placed = await prisma.$queryRaw<Placed[]>`
    SELECT deal.invite_id AS id, deal.conversation_id::text AS "conversationId", deal.property_id AS "homeId"
    FROM app_private.deals deal
    JOIN public."Invite" invite ON invite.id = deal.invite_id
    JOIN public."Conversation" conversation ON conversation.id = deal.conversation_id
    WHERE ${mine(viewerId, role, homeId)} AND ${partOf} = ${part}
    ORDER BY ${ORDER[part]}, invite.id DESC LIMIT ${STEP * steps}::integer`;
  const rows = await readInvites(placed, viewerId, role, { chats: part === "open", fits: role === "BUYER" && part !== "past" });
  return rows.map((row) => ({ ...row, home: lineHome(row.home) }));
}

export type Placed = { conversationId: string; homeId: string; id: string };

/**
 * These invites in this order, as one of their two people sees them. `placed` has to be theirs. `chats`: with what goes on
 * in each chat, `fits`: with how each home compares with the buyer's wishes.
 */
export async function readInvites(placed: Placed[], viewerId: string, role: DealRole, read: { chats: boolean; fits: boolean }): Promise<(Omit<InviteRow, "home"> & { home: HomeFacts })[]> {
  const ids = placed.map(({ id }) => id);
  const compares = read.fits && ids.length > 0;
  const [deals, invites, chats, profile, areas] = await Promise.all([
    dealsOf(prisma, viewerId, { inviteIds: ids }),
    prisma.invite.findMany({
      select: {
        buyerProfile: { select: { user: { select: personSelect } } }, conversation: { select: { messages: { select: lineSelect, where: { kind: "INVITE" } }, propertySnapshot: true } },
        id: true, property: { select: homeSelect }, seller: { select: personSelect },
      },
      where: { id: { in: ids } },
    }),
    chatsOf(viewerId, read.chats ? placed.map(({ conversationId }) => conversationId) : []),
    compares ? prisma.buyerProfile.findUnique({ select: wishesSelect, where: { userId: viewerId } }) : null,
    areasOfHomes(prisma, compares ? placed.map((place) => place.homeId) : []),
  ]);
  const wishes = profile && buyerWishes(profile);
  const dealOf = new Map(deals.map((deal) => [deal.inviteId, deal]));
  const inviteOf = new Map(invites.map((invite) => [invite.id, invite]));
  return placed.flatMap(({ conversationId, id }) => {
    const deal = dealOf.get(id);
    const invite = inviteOf.get(id);
    if (!deal || !invite) return [];
    const { messages: [opening], propertySnapshot: snapshot } = invite.conversation!;
    const state = dealState(deal);
    const home = homeFor(role, invite.property, { shown: deal.homeShown, snapshot, version: deal.homeVersion });
    return [{
      buyerProfileId: deal.buyerProfileId,
      chat: chats.get(conversationId) ?? null,
      chats: chatsOn(deal),
      conversationId,
      fit: wishes && state.kind !== "ended" ? matchHome({ ...home, inArea: liesIn(areas.get(home.id), wishes.areas) }, wishes) : [],
      home,
      id,
      message: lineFor(opening!, viewerId, deal.otherId).text,
      person: publicPerson(role === "BUYER" ? invite.seller : invite.buyerProfile.user),
      seen: deal.viewedAt !== null,
      sentAt: deal.sentAt.toISOString(),
      state,
    }];
  });
}

/** How many invites wait for this buyer's reply, for the tab. */
export async function waitingInvites(buyerId: string) {
  const [{ count }] = await prisma.$queryRaw<{ count: number }[]>`SELECT ${waitingInviteCount(buyerId)} AS count`;
  return count;
}
