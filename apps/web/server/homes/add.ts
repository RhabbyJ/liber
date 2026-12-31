import { prisma } from "@liber/db";
import { MAX_HOMES, type HomeType } from "@liber/validators";
import type { SessionUser } from "../authz";
import { inTransaction, type Tx } from "../core/db";
import { conflict } from "../core/errors";
import { lockList, requireSellerWrites } from "./lock";
import { locate, placeOf, sameHome } from "./place";
import { lookUpRecords } from "./records";

type AddedHome = {
  homeId: string;
  /** The seller has had this home for a while: nothing was added. */
  known: "archived" | "listed" | null;
};

/** Begins a home with its address. What public records know about it is filled in, for the seller to check. */
export async function addHome(user: SessionUser, { type, ...typed }: { city: string | null; street: string; type: HomeType; unit: string | null; zip: string }): Promise<AddedHome> {
  requireSellerWrites(user);
  const place = await placeOf(typed);
  const known = await sameHome(prisma, user.id, place);
  if (known) return again(known);
  await refuseWhenListFull(prisma, user.id); // before the lookups, which cost money
  const [located, record] = await Promise.all([locate(place), lookUpRecords(user.id, place, type)]);

  return inTransaction(async (tx) => {
    await lockList(tx, user.id); // the second press of a double click finds the home of the first
    const twin = await sameHome(tx, user.id, located);
    if (twin) return again(twin);
    await refuseWhenListFull(tx, user.id);
    const { id } = await tx.sellerProperty.create({
      data: {
        ...located, ...record?.facts, ownerUserId: user.id, propertyType: type, providerPropertyId: record?.id,
        ...(record?.owner ? { recordOwner: record.owner, recordOwnerVersion: 1 } : {}),
      },
      select: { id: true },
    });
    return { homeId: id, known: null };
  });
}

const again = ({ added, archived, id }: { added: boolean; archived: boolean; id: string }): AddedHome => ({ homeId: id, known: archived ? "archived" : added ? null : "listed" });

/** Archived homes do not count. */
export const isListFull = async (client: Pick<Tx, "sellerProperty">, sellerId: string) => await client.sellerProperty.count({ where: { archivedAt: null, ownerUserId: sellerId } }) >= MAX_HOMES;
export const LIST_FULL = `You have ${MAX_HOMES} homes on LiberDoor, the most there can be. Archive one first.`;
export async function refuseWhenListFull(client: Pick<Tx, "sellerProperty">, sellerId: string) {
  if (await isListFull(client, sellerId)) throw conflict(LIST_FULL);
}
