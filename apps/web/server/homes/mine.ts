import { prisma } from "@liber/db";
import type { HomeFacts } from "../../lib/home-facts";
import { homeFacts, homeSelect } from "./facts";

export type MyHome = HomeFacts & {
  /** Verified and ready to invite buyers with. */
  ready: boolean;
};

/** The seller's homes that are not archived, ready ones first: for "Which home?" lists. */
export async function myHomes(sellerId: string): Promise<MyHome[]> {
  const homes = await prisma.sellerProperty.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { ...homeSelect, ready: true }, where: { archivedAt: null, ownerUserId: sellerId },
  });
  return homes.map((home) => ({ ...homeFacts(home), ready: Boolean(home.ready) })).sort((a, b) => Number(b.ready) - Number(a.ready));
}

/** The database's own answer to "may this home invite?". */
export async function readyHomeIds(sellerId: string) {
  const homes = await prisma.sellerProperty.findMany({ select: { id: true }, where: { ownerUserId: sellerId, ready: true } });
  return new Set(homes.map(({ id }) => id));
}
