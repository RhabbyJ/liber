import { prisma, Prisma } from "@liber/db";
import type { Tx } from "../core/db";
import { testingMode } from "../testing-mode";
import { accountName } from "./names";

const GIVEN = ["testing_mode.access_granted", "admin_role_preview_self_grant"];
const CHOSEN = ["admin.added", "admin.kept"];

/**
 * SQL: whether an admin has the role only because testing mode gives it to everybody, and nobody has decided since that
 * it stays. The role itself does not say where it came from, so this is the one question the audit log answers.
 * scripts/readiness.mjs asks the same.
 */
export const roleFromTesting = (userId: Prisma.Sql) => Prisma.sql`coalesce((
  SELECT log.action = ANY (${GIVEN}::text[]) FROM public."AdminAuditLog" log
  WHERE log."targetType" = 'user' AND log."targetId" = ${userId}::text AND log.action = ANY (${[...GIVEN, ...CHOSEN]}::text[])
    AND log.metadata->>'admin' IS DISTINCT FROM 'false'
  ORDER BY log."createdAt" DESC, log.id DESC LIMIT 1), false)`;

export async function hasRoleFromTesting(userId: string, db: Pick<Tx, "$queryRaw"> = prisma) {
  const [{ testing }] = await db.$queryRaw<[{ testing: boolean }]>`SELECT ${roleFromTesting(Prisma.sql`${userId}`)} AS testing`;
  return testing;
}

type Admin = { email: string; id: string; name: string | null; testing: boolean };

/** Every admin, the first one first. */
export const admins = (db: Pick<Tx, "$queryRaw"> = prisma) => db.$queryRaw<Admin[]>`
  SELECT person.id::text AS id, person.email, person.name, ${roleFromTesting(Prisma.sql`person.id`)} AS testing
  FROM public."User" person WHERE 'ADMIN' = ANY (person.roles) ORDER BY person."createdAt", person.id`;

export type LeftFromTesting = {
  /** Those who lose the role when the asking admin presses "Keep only me". */
  leaving: { href: string; name: string }[];
  /** Whether the asking admin is only one because of testing mode, too. */
  me: boolean;
  /** Those somebody has chosen. They stay. */
  staying: string[];
};

/** Admins that testing mode left behind, or null when there are none, and while it is on: then everybody is one. */
export async function leftFromTesting(adminId: string): Promise<LeftFromTesting | null> {
  if (testingMode()) return null;
  const all = await admins();
  if (!all.some(({ testing }) => testing)) return null;
  const others = all.filter(({ id }) => id !== adminId);
  return {
    leaving: others.filter(({ testing }) => testing).map((one) => ({ href: `/admin/people/${one.id}`, name: accountName(one) })),
    me: all.some(({ id, testing }) => id === adminId && testing),
    staying: others.filter(({ testing }) => !testing).map(accountName),
  };
}
