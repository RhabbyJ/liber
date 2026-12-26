import { prisma } from "@liber/db";
import type { HomeFacts } from "../../lib/home-facts";
import { mine, readInvites, type InviteRow, type Placed } from "./lists";

/** An invited home beside others. */
export type ComparedInvite = Pick<InviteRow, "fit" | "id" | "person" | "state"> & {
  /** The chat, once they are in contact. */
  chat: string | null;
  /** With one photo, and without what a comparison does not show. */
  home: HomeFacts;
  /** What this buyer wrote down for themselves. */
  note: string;
};

/** Nobody has more to choose from at once. */
const MOST = 50;

/**
 * The homes a buyer can still have: first the invites that wait, the most urgent one at the top, then the ones they are in
 * contact about, the liveliest at the top. `asked` are the ones in the address: they come before all others.
 */
export async function comparableInvites(buyerId: string, asked: string[]): Promise<ComparedInvite[]> {
  const placed = await prisma.$queryRaw<(Placed & { note: string })[]>`
    SELECT deal.invite_id AS id, deal.conversation_id::text AS "conversationId", deal.property_id AS "homeId", coalesce(invite."buyerNote", '') AS note
    FROM app_private.deals deal
    JOIN public."Invite" invite ON invite.id = deal.invite_id
    JOIN public."Conversation" conversation ON conversation.id = deal.conversation_id
    WHERE ${mine(buyerId, "BUYER")} AND deal.phase <> 'ENDED'
    ORDER BY deal.invite_id = ANY (${asked}::text[]) DESC, deal.phase <> 'WAITING', deal.hold IS NOT NULL,
      CASE deal.phase WHEN 'WAITING' THEN invite."expiresAt" END, conversation."lastMessageAt" DESC, invite.id DESC
    LIMIT ${MOST}::integer`;
  const noteOf = new Map(placed.map(({ id, note }) => [id, note]));
  const rows = await readInvites(placed, buyerId, "BUYER", { chats: false, fits: true });
  return rows.flatMap(({ chats, conversationId, fit, home, id, person, state }) => (state.kind === "ended" ? [] : [{
    chat: chats && state.kind === "open" ? conversationId : null, fit, home: { ...home, at: null, description: null, photos: home.photos.slice(0, 1) }, id, note: noteOf.get(id)!, person, state,
  }]));
}
