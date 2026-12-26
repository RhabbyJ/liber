import { AsyncLocalStorage } from "node:async_hooks";
import type { SessionUser } from "../authz";
import type { Tx } from "../core/db";
import { scope } from "./transaction";

const signedIn = new AsyncLocalStorage<string>();

/** Runs server code as this person. */
export function as<T>(userId: string, run: () => T) {
  return signedIn.run(userId, run);
}

/** What getSessionUser() returns for this person. */
export async function sessionUser(tx: Tx, id: string): Promise<SessionUser | null> {
  const person = await tx.user.findUnique({
    select: {
      avatarVariant: true, buyerProfile: { select: { hiddenAt: true, id: true, status: true } }, email: true, id: true, name: true, roles: true,
      sellerAccess: { select: { status: true } }, status: true,
    },
    where: { id },
  });
  if (person?.status !== "ACTIVE") return null;
  const { avatarVariant, buyerProfile, email, name, roles, sellerAccess } = person;
  return {
    avatarVariant, buyerProfile: buyerProfile && { hidden: buyerProfile.hiddenAt !== null, id: buyerProfile.id, status: buyerProfile.status },
    email, id, name, roles, sellerStatus: sellerAccess?.status ?? null,
  };
}

export async function whoIsSignedIn() {
  const id = signedIn.getStore();
  return id ? sessionUser(scope.getStore()!.tx, id) : null;
}
