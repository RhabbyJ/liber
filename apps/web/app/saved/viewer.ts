import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { LAST_HOME } from "../../components/buyer/last-home";
import { hasRole, isApprovedSeller, seesBuyers, type SessionUser } from "../../server/authz";
import { myHomes } from "../../server/homes/mine";
import { requireUser } from "../../server/session";

/** Saved belongs to people who sell, and to admins. `allowed`: they may see buyers. A seller who is not approved may not yet. */
export async function savedViewer(here: string) {
  const user = await requireUser(here);
  if (!hasRole(user, "SELLER") && !hasRole(user, "ADMIN")) notFound();
  return { allowed: seesBuyers(user), user };
}

/**
 * The seller's homes, and the one that buyers are compared with: the one in the address, else the one used last, unless it
 * cannot invite and another can, else the first.
 */
export async function homesToCompare(user: SessionUser, asked: string | undefined) {
  if (!isApprovedSeller(user)) return { home: undefined, homes: [] };
  const [homes, last] = [await myHomes(user.id), (await cookies()).get(LAST_HOME)?.value];
  const used = homes.find(({ id }) => id === last);
  const home = homes.find(({ id }) => id === asked) ?? (used?.ready === homes[0]?.ready ? used : undefined) ?? homes[0];
  return { home, homes: homes.map(({ id, name, ready }) => ({ id, name, ready })) };
}

/** One value of an address: a second one of the same name is nobody's intention. */
export const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);
export type Query = Promise<Record<string, string | string[] | undefined>>;
