import type { prisma } from "@liber/db";
import { hasRole, type SessionUser } from "../authz";
import type { Tx } from "../core/db";
import { AppError, notFound } from "../core/errors";

/** Somebody whose seller access was taken away can look at their homes, not change them. */
export function requireSellerWrites(user: SessionUser) {
  if (!hasRole(user, "SELLER")) throw notFound();
  if (user.sellerStatus === "SUSPENDED") throw new AppError("FORBIDDEN", "Your seller account is on hold, so your homes can't be changed right now.");
}

/** A home that was archived meanwhile, or has another address than the one the person was looking at (`version`), stays as it is. */
export function refuseWhenMoved({ archivedAt, identityVersion }: { archivedAt: Date | null; identityVersion: number }, version?: number) {
  if (archivedAt) throw new AppError("HOME_ARCHIVED", "This home is archived. Bring it back to change it.", { status: 409 });
  if (version !== undefined && identityVersion !== version) {
    throw new AppError("HOME_CHANGED", "The address of this home was changed in the meantime. Reload the page to go on.", { status: 409 });
  }
}

/** The person's own home, for changing it. Without a transaction it is only a first look; lockHome() decides. */
export async function findHome(client: Pick<typeof prisma, "sellerProperty">, sellerId: string, homeId: string, version?: number) {
  const home = await ownHome(client, sellerId, homeId);
  refuseWhenMoved(home, version);
  return home;
}

/** The same, held still until the transaction ends. A home is always locked before its invites and conversations. */
export async function lockHome(tx: Tx, sellerId: string, homeId: string, version?: number) {
  const home = await holdHome(tx, sellerId, homeId);
  refuseWhenMoved(home, version);
  return home;
}

/**
 * Whatever gives a seller's list an address (adding a home, moving one, bringing one back) takes turns with this, so one
 * address never becomes two homes. It comes before the home itself.
 */
export async function lockList(tx: Tx, sellerId: string) {
  await tx.$queryRaw`SELECT 1 FROM public."User" WHERE id = ${sellerId}::uuid FOR NO KEY UPDATE`;
}

/** Holds a home still that may be archived. */
export async function holdHome(tx: Tx, sellerId: string, homeId: string) {
  await tx.$queryRaw`SELECT 1 FROM public."SellerProperty" WHERE id = ${homeId} AND "ownerUserId" = ${sellerId}::uuid FOR NO KEY UPDATE`;
  return ownHome(tx, sellerId, homeId);
}

async function ownHome(client: Pick<typeof prisma, "sellerProperty">, sellerId: string, homeId: string) {
  const home = await client.sellerProperty.findFirst({ where: { id: homeId, ownerUserId: sellerId } });
  if (!home) throw notFound();
  return home;
}
