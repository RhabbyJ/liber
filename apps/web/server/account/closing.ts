import { prisma } from "@liber/db";
import { PLANS } from "@liber/validators";
import type { SessionUser } from "../authz";
import { unfinishedDeals } from "../deals/deals";
import { planOf } from "../plans/plans";

/** What somebody has that ends with their account, see closeAccount() in admin/accounts.ts. They read it before they decide. */
export async function whatCloses({ buyerProfile, id }: Pick<SessionUser, "buyerProfile" | "id">) {
  const [homes, invited, inviting, { plan, until }] = await Promise.all([
    prisma.sellerProperty.count({ where: { archivedAt: null, ownerUserId: id } }),
    buyerProfile ? unfinishedDeals(prisma, { buyerProfileId: buyerProfile.id }) : [],
    unfinishedDeals(prisma, { sellerId: id }),
    planOf(prisma, id),
  ]);
  return { hasDeals: invited.length + inviting.length > 0, hasProfile: buyerProfile?.status === "ACTIVE" && !buyerProfile.hidden, homes, plan: until ? PLANS[plan].name : null };
}
