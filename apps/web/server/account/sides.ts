import { audit } from "../audit";
import { missingSide, type AppRole, type Side } from "../authz";
import { inTransaction } from "../core/db";
import { conflict, signedOut } from "../core/errors";
import { askForSellerAccess } from "./accounts";

/**
 * Whoever only buys can sell as well, and the other way round: afterwards the account is as if both had been chosen at
 * sign-up. When it is so already, because of another window for example, nothing happens.
 */
export const addSide = (userId: string, side: Side) => inTransaction(async (tx) => {
  // An admin who shuts the account holds it, too.
  const [person] = await tx.$queryRaw<{ roles: AppRole[] }[]>`
    SELECT roles::text[] AS roles FROM public."User" WHERE id = ${userId}::uuid AND status = 'ACTIVE' FOR NO KEY UPDATE`;
  if (!person) throw signedOut();
  if (person.roles.includes(side)) return;
  if (missingSide(person) !== side) throw conflict("This didn't work. Load the page again.");
  await tx.user.update({ data: { roles: [...person.roles, side] }, select: { id: true }, where: { id: userId } });
  if (side === "SELLER") {
    await askForSellerAccess(userId, tx);
    // Nobody can have approved somebody who didn't sell. Only a verified home opens whole profiles.
    await tx.sellerAccess.updateMany({ data: { reason: null, reviewedAt: null, reviewedByUserId: null, status: "PENDING" }, where: { status: "APPROVED", userId } });
  }
  await audit(tx, { action: "person.side_added", actorId: userId, details: { side }, target: { id: userId, type: "user" } });
});
