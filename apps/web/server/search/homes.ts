import { prisma } from "@liber/db";
import type { HomeFacts } from "../../lib/home-facts";
import { areasOfHomes } from "../areas/home-areas";
import { areasNearHomes } from "../areas/near-homes";
import { homeFacts, homeSelect } from "../homes/facts";
import type { HomeInSearch } from "./match-sql";

/** This seller's own homes with everything a search compares. Whoever asks for somebody else's, or for an archived one, gets nothing. */
export async function homesInSearch(sellerId: string, homeIds: string[]): Promise<(HomeInSearch & { areas: Set<string>; facts: HomeFacts })[]> {
  if (!homeIds.length) return [];
  const homes = await prisma.sellerProperty.findMany({ select: homeSelect, where: { archivedAt: null, id: { in: homeIds }, ownerUserId: sellerId } });
  const ids = homes.map(({ id }) => id);
  const [areas, near] = await Promise.all([areasOfHomes(prisma, ids), areasNearHomes(prisma, ids)]);
  return homes.map((home) => ({ areas: areas.get(home.id)!, facts: homeFacts(home), id: home.id, near: near.get(home.id)! }));
}
