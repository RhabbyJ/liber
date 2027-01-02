import { Prisma, type prisma } from "@liber/db";
import { CLOSED } from "../account/door";

type Reader = Pick<typeof prisma, "$queryRaw">;

/** Every name somebody goes by: on the account, and on an ID that was checked. Without accents, in capitals. */
const namesOf = (userId: string) => Prisma.sql`
  SELECT app_private.plain_words(name) AS name FROM public."User" WHERE id = ${userId}::uuid AND btrim(coalesce(name, '')) <> ''
  UNION SELECT app_private.plain_words("nameOnId") FROM public."IdentityCheck" WHERE "userId" = ${userId}::uuid AND status = 'VERIFIED' AND "nameOnId" <> ''`;

/** Other accounts that go by one of these names, whether it is another person or the same one again. */
const others = (userId: string) => Prisma.sql`
  WITH mine AS MATERIALIZED (${namesOf(userId)})
  SELECT other.id, other.email, other."createdAt",
    other.status = 'SUSPENDED' AND other."suspendedReason" IS DISTINCT FROM ${CLOSED}
      OR EXISTS (SELECT 1 FROM public."SellerAccess" access WHERE access."userId" = other.id AND access.status IN ('REJECTED', 'SUSPENDED')) AS shut
  FROM public."User" other
  WHERE other.id <> ${userId}::uuid AND other."erasedAt" IS NULL AND (
    app_private.plain_words(other.name) IN (SELECT name FROM mine)
    OR other.id IN (SELECT "userId" FROM public."IdentityCheck" WHERE status = 'VERIFIED' AND app_private.plain_words("nameOnId") IN (SELECT name FROM mine)))`;

export type Twin = { email: string; id: string; /** An admin has shut this account or its seller access. */ shut: boolean };

/** For an admin who wonders whether somebody is here twice. The shut ones first. */
export const sameNames = (client: Reader, userId: string, most = 3) => client.$queryRaw<Twin[]>`
  SELECT id::text, email, shut FROM (${others(userId)}) twin ORDER BY shut DESC, "createdAt" DESC LIMIT ${most}`;

/**
 * Whether somebody of this name was shut out, or had a home refused, with another account. Names repeat, so this is no proof:
 * it only means that a person looks before anything is verified by itself.
 */
export async function mayBeBack(client: Reader, userId: string) {
  const [{ found }] = await client.$queryRaw<[{ found: boolean }]>`
    SELECT EXISTS (
      SELECT 1 FROM (${others(userId)}) twin WHERE shut OR EXISTS (
        SELECT 1 FROM public."PropertyVerificationDecision" said JOIN public."SellerProperty" home ON home.id = said."propertyId"
        WHERE home."ownerUserId" = twin.id AND said.decision = 'REJECTED')) AS found`;
  return found;
}
