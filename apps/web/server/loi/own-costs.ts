import { prisma } from "@liber/db";
import { moneyFor, readMoney, withOwnCosts, type LoiMyMoney, type LoiOwnCosts, type LoiRole } from "@liber/validators";
import { notFound } from "../core/errors";
import { featureOn } from "../features";
import { knownTo } from "./state";
import type { Version } from "./thread";

// What somebody expects to pay besides is kept with the home, so it counts in every letter for it and nobody has to enter
// it once more for the next buyer. It is theirs alone: no letter, no notice and no other person's page has any of it.

/** By home. Homes this person has noted nothing for are missing. */
export async function ownCostsOf(userId: string, homeIds: string[]): Promise<Map<string, LoiOwnCosts>> {
  const rows = await prisma.loiOwnCosts.findMany({ select: { costs: true, propertyId: true }, where: { propertyId: { in: homeIds }, userId } });
  return new Map(rows.map(({ costs, propertyId }) => [propertyId, costs as LoiOwnCosts]));
}

/** `letterId` is the letter they were looking at: it says which home, and that it is any of their business. */
export async function saveOwnCosts(userId: string, letterId: string, { agent, other }: LoiOwnCosts) {
  const letter = await prisma.loiNegotiation.findFirst({ select: { buyerUserId: true, propertyId: true, sellerUserId: true }, where: { AND: [knownTo(userId), { id: letterId }] } });
  if (!letter || !featureOn("LOI", letter.buyerUserId, letter.sellerUserId)) throw notFound();
  const mine = { propertyId: letter.propertyId, userId };
  const costs = { agent: letter.sellerUserId === userId ? agent : null, other };
  await prisma.loiOwnCosts.upsert({ create: { ...mine, costs }, select: { userId: true }, update: { costs }, where: { userId_propertyId: mine } });
}

/** What a version comes to for one side: the result as it was stored, with what they expect to pay besides once they have noted it. */
export function moneyOf(role: LoiRole, { stored, terms }: Pick<Version, "stored" | "terms">, own: LoiOwnCosts | null): LoiMyMoney {
  const money = moneyFor(role, readMoney(stored, terms));
  return own ? withOwnCosts(money, own) : money;
}
