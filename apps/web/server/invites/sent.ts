import { prisma } from "@liber/db";
import type { DealState } from "../../lib/deal-text";
import type { Asked } from "../../lib/invite-list";
import { turnedDown, type NextStep } from "../../lib/invite-next";
import type { SessionUser } from "../authz";
import { buyersOpenTo } from "../buyers/access";
import { dealsOf, dealState } from "../deals/deals";
import { homeName } from "../homes/facts";
import { readyHomeIds } from "../homes/mine";
import { inviteList, type InviteList, type InviteRow } from "./lists";
import { reminderOf, type Reminder } from "./remind";

/** One invite as the seller who sent it sees it. */
export type SentRow = InviteRow & {
  /** Only once it is over. */
  next: NextStep | null;
  /** Whether the seller may open the buyer's page. Why not is never said. */
  open: boolean;
  /** Only while it waits. */
  reminder: Reminder | null;
};

export type SentInvites = Omit<InviteList, "rows"> & {
  /** The home the list is about. Null when it is about all of them. */
  homeId: string | null;
  /** The homes the seller has invited with, to choose from. */
  homes: { id: string; name: string }[];
  rows: SentRow[];
};

/** `homeId` comes from the address. One that is not among these homes is as good as none. */
export async function sentInvites(seller: SessionUser, { homeId: asked, ...which }: Asked): Promise<SentInvites> {
  const homes = await homesWithInvites(seller.id);
  const homeId = homes.find(({ id }) => id === asked)?.id;
  const { rows, ...list } = await inviteList(seller.id, "SELLER", { ...which, homeId });
  const [buyers, next, reminders] = await Promise.all([
    buyersOpenTo(seller, [...new Set(rows.map(({ buyerProfileId }) => buyerProfileId))]),
    whatNext(seller.id, list.part === "past" ? rows : []),
    reminderOf(prisma, list.part === "waiting" ? rows.map(({ id }) => id) : []),
  ]);
  return {
    ...list, homeId: homeId ?? null, homes,
    rows: rows.map((row) => {
      const buyer = buyers.get(row.buyerProfileId);
      return { ...row, next: (buyer?.listed && next.get(row.id)) || null, open: Boolean(buyer), reminder: reminders.get(row.id) ?? null };
    }),
  };
}

async function homesWithInvites(sellerId: string) {
  const homes = await prisma.sellerProperty.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { addressLine1: true, addressLine2: true, city: true, id: true, propertyType: true },
    where: { invites: { some: {} }, ownerUserId: sellerId },
  });
  return homes.map((home) => ({ id: home.id, name: homeName(home) }));
}

/** What the seller can do after this one invite, for the chat it opened. Null as well when the buyer takes no more invites. */
export async function nextStepOf(seller: SessionUser, inviteId: string): Promise<NextStep | null> {
  const invite = await prisma.invite.findFirst({ select: { buyerProfileId: true, id: true }, where: { id: inviteId, sellerId: seller.id } });
  if (!invite) return null;
  const [buyers, next] = await Promise.all([buyersOpenTo(seller, [invite.buyerProfileId]), whatNext(seller.id, [invite])]);
  return (buyers.get(invite.buyerProfileId)?.listed && next.get(inviteId)) || null;
}

/** Only the latest invite for a home suggests it again, and only the latest one to a buyer suggests another home. */
async function whatNext(sellerId: string, invites: Pick<InviteRow, "buyerProfileId" | "id">[]): Promise<Map<string, NextStep>> {
  if (!invites.length) return new Map();
  const [ready, latest] = await Promise.all([readyHomeIds(sellerId), latestDeals(sellerId, [...new Set(invites.map(({ buyerProfileId }) => buyerProfileId))])]);
  return new Map(invites.flatMap(({ buyerProfileId, id }): [string, NextStep][] => {
    const theirs = latest.filter((deal) => deal.buyerProfileId === buyerProfileId);
    const own = theirs.find((deal) => deal.id === id);
    if (own?.state.kind !== "ended") return [];
    if (!turnedDown(own.state) && ready.has(own.homeId)) return [[id, "AGAIN"]];
    const taken = theirs.filter(({ state }) => state.kind !== "ended" || turnedDown(state)).map(({ homeId }) => homeId);
    return own === theirs[0] && [...ready].some((homeId) => homeId !== own.homeId && !taken.includes(homeId)) ? [[id, "OTHER_HOME"]] : [];
  }));
}

/** This seller's latest invite for each home to each of these buyers, newest first. */
async function latestDeals(sellerId: string, buyerProfileIds: string[]): Promise<{ buyerProfileId: string; homeId: string; id: string; state: DealState }[]> {
  const ids = (await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM (
      SELECT DISTINCT ON ("buyerProfileId", "propertyId") id, "sentAt" FROM public."Invite"
      WHERE "sellerId" = ${sellerId}::uuid AND "buyerProfileId" = ANY (${buyerProfileIds}::text[])
      ORDER BY "buyerProfileId", "propertyId", "sentAt" DESC, id DESC) latest
    ORDER BY "sentAt" DESC, id DESC`).map(({ id }) => id);
  const deals = new Map((await dealsOf(prisma, sellerId, { inviteIds: ids })).map((deal) => [deal.inviteId, deal]));
  return ids.flatMap((id) => {
    const deal = deals.get(id);
    return deal ? [{ buyerProfileId: deal.buyerProfileId, homeId: deal.propertyId, id, state: dealState(deal) }] : [];
  });
}
