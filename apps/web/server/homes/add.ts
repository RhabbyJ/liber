import { prisma } from "@liber/db";
import { PAID_PLANS, PLANS, type HomeType, type PaidPlan } from "@liber/validators";
import { countOf } from "../../lib/format";
import type { SessionUser } from "../authz";
import { inTransaction, type Tx } from "../core/db";
import { AppError } from "../core/errors";
import { limitsOf } from "../plans/plans";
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
  const located = await locate(place);
  const record = await lookUpRecords(user.id, located, type); // by the address as it is really written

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

export type ListFull = {
  /** How many have to go before there is room for another one. After a plan has ended that can be several. */
  archive: number;
  homes: number;
  /** They pay for a plan already, so another one is a change of it. */
  isPaying: boolean;
  /** Of the plan they have. */
  name: string;
  /** The smallest plan with room for one more, or null when there is none. */
  plan: PaidPlan | null;
  room: number;
};
/** "You have 5 homes, and Free has room for 1." */
export const fullText = ({ homes, name, room }: ListFull) => `You have ${countOf(homes, "home")}, and ${name} has room for ${room}.`;

/** Why this seller can add no home now, or null. Archived ones do not count. */
export async function listFull(client: Pick<Tx, "sellerSubscription" | "sellerProperty">, sellerId: string): Promise<ListFull | null> {
  const { homes: room, name = "LiberDoor" } = await limitsOf(client, sellerId);
  const homes = await client.sellerProperty.count({ where: { archivedAt: null, ownerUserId: sellerId } });
  if (homes < room) return null;
  return { archive: homes - room + 1, homes, isPaying: room > PLANS.FREE.homes, name, plan: PAID_PLANS.find((plan) => PLANS[plan].homes > homes) ?? null, room };
}
export async function refuseWhenListFull(client: Pick<Tx, "sellerSubscription" | "sellerProperty">, sellerId: string) {
  const full = await listFull(client, sellerId);
  if (!full) return;
  const { archive, plan } = full;
  throw new AppError(plan ? "PLAN_LIMIT" : "CONFLICT", `${fullText(full)} For one more, ${plan ? `get ${PLANS[plan].name} or ` : ""}archive ${archive === 1 ? "one" : archive}.`, { status: 409 });
}
