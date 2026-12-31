import { prisma } from "@liber/db";
import { OPENINGS, rowId, type Opening } from "@liber/validators";
import type { BuyerFacts } from "../../lib/buyer-facts";
import type { DealState } from "../../lib/deal-text";
import type { HomeFacts } from "../../lib/home-facts";
import { matchHome, type MatchLine } from "../../lib/match";
import { firstName, type Person } from "../../lib/person";
import type { Agreement } from "../../lib/property-steps";
import { liesIn } from "../areas/home-areas";
import type { SessionUser } from "../authz";
import { buyersOpenTo } from "../buyers/access";
import { byFit, dealsWith, homesOf, startWith, triedHomes } from "../buyers/buyer-page";
import { buyerFacts, buyerSelect } from "../buyers/facts";
import type { HomeStatus } from "../homes/status";
import { homeTalks } from "../homes/talks";
import { checkAhead, type CheckAhead } from "../identity/check";
import { showsId } from "../identity/checked";
import { publicPerson } from "../people";
import { invitesLeft, type InvitesLeft } from "./limits";

/** One of the seller's homes, as something to invite this buyer to. */
export type HomeChoice = {
  /** Buyers the seller has agreed on terms with for it. It can still be offered. */
  agreed: Agreement[];
  /** The latest invite for it to this buyer. As long as that is not over there is no second one. */
  before: { conversationId: string; state: DealState } | null;
  /** Whether it can be chosen. If not, `before` or `status` says why. */
  free: boolean;
  home: HomeFacts;
  lines: MatchLine[];
  ready: boolean;
  status: HomeStatus | null;
  /** What the seller wrote last about it, to whomever. */
  words: InviteWords | null;
};
type InviteWords = { note: string; opening: Opening };

/** What the page for writing an invite starts with. */
export type NewInvite = {
  /** No more than the seller's search shows of them. */
  buyer: Pick<BuyerFacts, "badges" | "id" | "person" | "wishes">;
  /** The best one to start with, unless the address names another; null when none is free. */
  homeId: string | null;
  /** The free ones first, the best fitting at the top. */
  homes: HomeChoice[];
  /** The ID check that stands before their first invite. */
  idCheck: CheckAhead;
  /** Buyers read that their ID was checked. */
  idVerified: boolean;
  limit: InvitesLeft;
  /** The seller as the buyer sees them. */
  seller: Person;
};

/** They take no new invites, but this seller still deals with them. */
export type AwayBuyer = { away: true; conversationId: string | null; person: Person };

/**
 * Null when this buyer takes no invites from this seller. Why is never said: see server/buyers/access.ts. `lastUsed` is
 * the home the seller last compared buyers with.
 */
export async function newInvite(seller: SessionUser, buyerProfileId: string, lastUsed?: string): Promise<AwayBuyer | NewInvite | null> {
  if (!rowId.safeParse(buyerProfileId).success) return null;
  const [open, profile, homes, deals, limit, words, idCheck, idVerified, talks] = await Promise.all([
    buyersOpenTo(seller, [buyerProfileId]),
    prisma.buyerProfile.findUnique({ select: buyerSelect, where: { id: buyerProfileId } }),
    homesOf(seller.id),
    dealsWith(seller.id, buyerProfileId),
    invitesLeft(seller.id),
    lastWords(seller.id),
    checkAhead(seller.id),
    showsId(prisma, seller.id),
    homeTalks(seller.id),
  ]);
  const access = open.get(buyerProfileId);
  if (!access || !profile) return null;
  const { badges, id, person, wishes } = buyerFacts(profile);
  if (!access.listed) return { away: true, conversationId: deals.find(({ state }) => state.kind !== "ended")?.conversationId ?? null, person };

  const choices = homes.map(({ areas, home, status }): HomeChoice => {
    const deal = deals.find(({ homeId }) => homeId === home.id);
    return {
      agreed: talks.get(home.id)?.agreed ?? [],
      before: deal ? { conversationId: deal.conversationId, state: deal.state } : null,
      free: home.ready && (!deal || deal.state.kind === "ended"),
      home: { ...home, photos: home.photos.map((photo, index) => (index ? { ...photo, placeholder: null } : photo)) },
      lines: matchHome({ ...home, inArea: liesIn(areas, wishes.areas) }, wishes),
      ready: home.ready,
      status: home.ready ? null : status,
      words: words.get(home.id) ?? null,
    };
  });
  // A home one of the two said no to comes after the others. No answer is not a no.
  const tried = triedHomes(deals);
  const rank = ({ free, home }: HomeChoice) => (free ? 2 : 0) + (tried.includes(home.id) ? 0 : 1);
  choices.sort((one, other) => rank(other) - rank(one) || byFit(one, other));
  const asked = deals.find(({ state }) => state.kind === "ended" && state.interestedAt)?.homeId;
  const start = startWith(choices.filter(({ free }) => free).map(({ home, ready }) => ({ facts: home, ready })), { lastUsed, tried, wanted: [asked] });
  return { buyer: { badges, id, person, wishes }, homeId: start, homes: choices, idCheck, idVerified, limit, seller: publicPerson(seller) };
}

/**
 * The seller's own words in the last invite for each home, for whoever invites one buyer after the other. Not when they
 * name the buyer they were for, nor what LiberDoor has taken out of the chat.
 */
async function lastWords(sellerId: string): Promise<Map<string, InviteWords>> {
  const rows = await prisma.$queryRaw<(Parameters<typeof publicPerson>[0] & { homeId: string; note: string; opening: string })[]>`
    SELECT home.id AS "homeId", person.id::text, person.name, person.email, person."avatarVariant", last.note, last.opening
    FROM public."SellerProperty" home
    CROSS JOIN LATERAL (
      SELECT invite.id, invite."buyerProfileId", invite."openingNote" AS note, invite."openingTemplateKey" AS opening FROM public."Invite" invite
      WHERE invite."propertyId" = home.id AND invite."propertyIdentityVersion" = home."identityVersion" AND invite."openingNote" IS NOT NULL
      ORDER BY invite."sentAt" DESC, invite.id DESC LIMIT 1) last
    JOIN public."BuyerProfile" profile ON profile.id = last."buyerProfileId"
    JOIN public."User" person ON person.id = profile."userId"
    JOIN public."Conversation" conversation ON conversation."inviteId" = last.id
    JOIN public."Message" message ON message."conversationId" = conversation.id AND message.kind = 'INVITE' AND message."moderationStatus" = 'ALLOWED'
    WHERE home."ownerUserId" = ${sellerId}::uuid`;
  return new Map(rows.flatMap(({ homeId, note, opening, ...person }) => {
    const known = OPENINGS.find(({ value }) => value === opening);
    const words = wordsOf(note);
    return known && !wordsOf(firstName(publicPerson(person))).some((part) => words.includes(part)) ? [[homeId, { note, opening: known.value }] as const] : [];
  }));
}

/** "José" and "Jose", "Mary-Ann" and "Mary Ann" are the same words. */
const wordsOf = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
