import type { AppRole, SellerStatus } from "./authz";
import { audit } from "./audit";
import { inTransaction } from "./core/db";

// What testing mode gives to everybody who signs in, see testing-mode.ts.

type Access = { roles: AppRole[]; sellerStatus: SellerStatus | null };
/** What somebody lacks. A seller who was turned down or suspended stays so: that was somebody's decision. */
const lacking = ({ roles, sellerStatus }: Access) => ({
  admin: !roles.includes("ADMIN"), seller: roles.includes("SELLER") && (sellerStatus === null || sellerStatus === "PENDING"),
});
export const lacksTestAccess = (person: Access) => Object.values(lacking(person)).includes(true);

export async function grantTestAccess(userId: string) {
  await inTransaction(async (tx) => {
    // The lock makes two pages that open at once do this one after the other.
    const [person] = await tx.$queryRaw<{ roles: AppRole[] }[]>`
      SELECT roles::text[] AS roles FROM public."User" WHERE id = ${userId}::uuid AND status = 'ACTIVE' FOR NO KEY UPDATE
    `;
    if (!person) return;
    const access = await tx.sellerAccess.findUnique({ select: { status: true }, where: { userId } });
    const { admin, seller } = lacking({ roles: person.roles, sellerStatus: access?.status ?? null });
    if (admin) await tx.user.update({ data: { roles: [...person.roles, "ADMIN"] }, select: { id: true }, where: { id: userId } });
    if (seller) {
      // Without a date nobody has approved it, so it ends together with testing mode.
      const approved = { reason: null, reviewedAt: null, reviewedByUserId: null, status: "APPROVED" } as const;
      await tx.sellerAccess.upsert({ create: { ...approved, userId }, select: { id: true }, update: approved, where: { userId } });
    }
    if (admin || seller) await audit(tx, { action: "testing_mode.access_granted", actorId: userId, details: { admin, seller }, target: { id: userId, type: "user" } });
  });
}
